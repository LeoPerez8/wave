import { largeCoverRadius, MOTION_MS, RADIUS } from "@wave/core";
import { useRef, useState, type ComponentRef } from "react";
import { Dimensions, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { flights } from "@/motion/flight";
import { useFlightSource, usePartAway } from "@/motion/flightSource";
import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { startPageFlight, usePageFlight } from "@/motion/pageFlight";

import { grid } from "./grid";
import { Mosaic } from "./Mosaic";
import { playlistPageSubject } from "./playlistPageSubject";

/** The playlist page's cover, on a screen [width] wide. */
export const playlistCoverSize = (width: number): number => width - grid.margin * 2;

/** What a tap on a playlist's row or card opens. */
export interface OpensPlaylist {
  readonly id: number;
  /** The covers its page shows (`artworkPaths`). */
  readonly covers: readonly string[];
}

/** The page's cover has landed by this share of the way, and then takes the copy's place. */
const COVER_LANDS = 0.8;
/** The page's own covers coming in over the row's, once loaded. */
const SHARPENS_MS = 160;

/**
 * A row or card whose cover, its four together, grows into the page's (`PlaylistCover`). Without
 * artwork there is nothing to grow. It listens to nothing until it's tapped.
 */
export function usePlaylistSource(
  opens: OpensPlaylist | undefined,
  { paths, size, radius }: { paths: readonly string[]; size: number; radius: number },
) {
  const cover = useRef<ComponentRef<typeof View>>(null);
  const target = paths.length === 0 ? undefined : opens;
  const { key, from, left } = useFlightSource(target?.id);
  const fly = () => {
    if (target === undefined) return;
    left(
      startPageFlight(
        playlistPageSubject(target.id),
        {
          ms: MOTION_MS.mosaicToPage,
          underChrome: true,
          keeps: true,
          parts: {
            cover: {
              draw: {
                waits: true,
                node: ({ onDrawn }) => (
                  <CoverCopy small={paths} from={size} large={target.covers} onDrawn={onDrawn} />
                ),
              },
              from: { at: from(cover), radius },
              window: [0, COVER_LANDS],
              dissolves: true,
            },
          },
        },
        "cover",
      ),
    );
  };
  return { cover, coverAway: usePartAway(key, "cover"), fly };
}

/**
 * A playlist's covers [size] wide: the [small] ones the row showed, [from] wide, grown to it, and the
 * [large] ones fading in over them once loaded.
 */
function GrownMosaic({
  small,
  from,
  large,
  size,
  radius,
  onReady,
}: {
  small: readonly string[];
  from: number;
  /** Undefined while they wait their turn. */
  large: readonly string[] | undefined;
  size: number;
  radius?: number | undefined;
  /** The small ones show. */
  onReady?: (() => void) | undefined;
}) {
  const sharp = useSharedValue(0);
  const sharpens = useAnimatedStyle(() => ({ opacity: sharp.get() }));
  return (
    <View style={{ width: size, height: size, borderRadius: radius, overflow: "hidden" }}>
      <View
        style={{
          position: "absolute",
          transformOrigin: "top left",
          transform: [{ scale: size / from }],
        }}
      >
        <Mosaic owner="small" paths={small} size={from} radius={RADIUS.none} onReady={onReady} />
      </View>
      {large !== undefined && (
        <Animated.View style={sharpens}>
          <Mosaic
            owner="head"
            paths={large}
            size={size}
            radius={RADIUS.none}
            onReady={() => sharp.set(withTiming(1, timingConfig(motionDuration(SHARPENS_MS))))}
          />
        </Animated.View>
      )}
    </View>
  );
}

/** The cover on its way, in a box the flight stretches from [from] to the page's. */
function CoverCopy({
  small,
  from,
  large,
  onDrawn,
}: {
  small: readonly string[];
  from: number;
  large: readonly string[];
  onDrawn: () => void;
}) {
  const [size] = useState(() => playlistCoverSize(Dimensions.get("window").width));
  // The large ones wait for the small to show, so the tap doesn't pay for them.
  const [drawn, setDrawn] = useState(false);
  return (
    <View
      style={{
        width: size,
        height: size,
        transformOrigin: "top left",
        transform: [{ scale: from / size }],
      }}
    >
      <GrownMosaic
        small={small}
        from={from}
        large={drawn ? large : undefined}
        size={size}
        onReady={() => {
          setDrawn(true);
          onDrawn();
        }}
      />
    </View>
  );
}

/** The playlist page's mosaic, which keeps the row's covers until its own have loaded. */
export function PlaylistCover({
  small,
  paths,
  size,
}: {
  small: readonly string[] | undefined;
  paths: readonly string[];
  size: number;
}) {
  const flight = usePageFlight();
  const [from] = useState(() => {
    const rect = flights.get().get(flight)?.parts["cover"]?.fromRect;
    return rect && Math.round(rect.right - rect.left);
  });
  const radius = largeCoverRadius(size);
  return small === undefined || from === undefined ? (
    <Mosaic owner="head" paths={paths} size={size} radius={radius} />
  ) : (
    <GrownMosaic small={small} from={from} large={paths} size={size} radius={radius} />
  );
}
