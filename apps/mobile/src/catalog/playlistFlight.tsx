import { largeCoverRadius, MOTION_MS, RADIUS } from "@wave/core";
import { useRef, useState, type ComponentRef, type ReactNode } from "react";
import { Dimensions, View } from "react-native";
import Animated, { useAnimatedStyle, type SharedValue } from "react-native-reanimated";

import { FOOTNOTE_SIZE } from "@/components/textVariants";
import { flights, type FlightCopy } from "@/motion/flight";
import { usePartAway } from "@/motion/flightSource";
import { usePageFlight } from "@/motion/pageFlight";
import { useRowPage } from "@/motion/rowPage";

import { grid } from "./grid";
import { Mosaic } from "./Mosaic";
import { COVER_GROWS, partedCover } from "./mosaicParting";
import { playlistPageSubject } from "./playlistPageSubject";

/** The playlist page's cover, on a screen [width] wide. */
export const playlistCoverSize = (width: number): number => width - grid.margin * 2;

/** What a tap on a playlist's row or card opens. */
export interface OpensPlaylist {
  readonly id: number;
  /** The covers its page shows (`artworkPaths`). */
  readonly covers: readonly string[];
}

interface Shown {
  readonly name: string;
  readonly nameSize: number;
  /** Its count, when that is what its line says. */
  readonly count: string | undefined;
  readonly paths: readonly string[];
  readonly size: number;
  readonly radius: number;
}

/**
 * A row or card whose four covers part, grow and join as the page's cover (`PlaylistCoverEnd`), the
 * name and the count going under them. A playlist with its own image, or one cover, grows whole.
 */
export function usePlaylistSource(
  opens: OpensPlaylist | undefined,
  { name, nameSize, count, paths, size, radius }: Shown,
) {
  const cover = useRef<ComponentRef<typeof View>>(null);
  // Without artwork there is nothing to grow.
  const target = paths.length === 0 ? undefined : opens;
  const { key, ...page } = useRowPage(target && playlistPageSubject(target.id), {
    ms: MOTION_MS.mosaicToPage,
    lead: "cover",
    window: COVER_GROWS,
    under: "cover",
    name: { text: name, size: nameSize },
    count: count === undefined ? undefined : { text: count, size: FOOTNOTE_SIZE },
    more: (from) => {
      const covers = target?.covers ?? paths;
      return {
        cover: {
          draw: {
            waits: true,
            node: (copy) => <MosaicCopy {...copy} small={paths} from={size} large={covers} />,
          },
          from: { at: from(cover), radius },
          window: COVER_GROWS,
        },
      };
    },
  });
  return { ...page, cover, coverAway: usePartAway(key, "cover") };
}

/**
 * A playlist's covers [size] wide: the [small] ones the row showed, [from] wide, grown to it, until
 * the [large] ones have loaded over them.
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
  const [sharp, setSharp] = useState(false);
  return (
    <View style={{ width: size, height: size, borderRadius: radius, overflow: "hidden" }}>
      {!sharp && (
        <View
          style={{
            position: "absolute",
            transformOrigin: "top left",
            transform: [{ scale: size / from }],
          }}
        >
          <Mosaic owner="small" paths={small} size={from} radius={RADIUS.none} onReady={onReady} />
        </View>
      )}
      {large !== undefined && (
        <View style={{ opacity: sharp ? 1 : 0 }}>
          <Mosaic
            owner="head"
            paths={large}
            size={size}
            radius={RADIUS.none}
            onReady={() => setSharp(true)}
          />
        </View>
      )}
    </View>
  );
}

const FOUR = [0, 1, 2, 3] as const;
const WHOLE = [0] as const;

/** The mosaic on its way, in a box the flight stretches from [from] to the page's cover. */
function MosaicCopy({
  small,
  from,
  large,
  progress,
  onDrawn,
}: FlightCopy & { small: readonly string[]; from: number; large: readonly string[] }) {
  const [size] = useState(() => playlistCoverSize(Dimensions.get("window").width));
  const places = small.length < 4 ? WHOLE : FOUR;
  const ready = useRef(new Set<number>());
  // The large ones wait for the small to show, so the tap doesn't pay for them.
  const [drawn, setDrawn] = useState(false);
  const show = (place: number) => () => {
    ready.current.add(place);
    if (ready.current.size < places.length) return;
    setDrawn(true);
    onDrawn();
  };
  const mosaic = (place: number) => (
    <GrownMosaic
      small={small}
      from={from}
      large={drawn ? large : undefined}
      size={size}
      onReady={show(place)}
    />
  );
  return (
    <View
      style={{
        width: size,
        height: size,
        transformOrigin: "top left",
        transform: [{ scale: from / size }],
      }}
    >
      {places === WHOLE
        ? mosaic(0)
        : places.map((place) => (
            <Parted key={place} place={place} from={from} size={size} progress={progress}>
              {mosaic(place)}
            </Parted>
          ))}
    </View>
  );
}

/** One cover of the four, cut out of the whole mosaic. */
function Parted({
  place,
  from,
  size,
  progress,
  children,
}: {
  place: number;
  from: number;
  size: number;
  progress: SharedValue<number>;
  children: ReactNode;
}) {
  const half = size / 2;
  const style = useAnimatedStyle(() => {
    const { left, top, side, corner } = partedCover(progress.get(), place, from, size);
    const scale = side / half;
    return {
      borderRadius: corner / scale,
      transform: [{ translateX: left }, { translateY: top }, { scale }],
    };
  });
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: 0,
          top: 0,
          width: half,
          height: half,
          overflow: "hidden",
          transformOrigin: "top left",
        },
        style,
      ]}
    >
      <View
        style={{
          position: "absolute",
          left: place % 2 === 0 ? 0 : -half,
          top: place < 2 ? 0 : -half,
        }}
      >
        {children}
      </View>
    </Animated.View>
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
