import { MOTION_MS, RADIUS, type OverlayRect } from "@wave/core";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, FOOTNOTE_LINE, grid, twoLineRowHeight } from "@/catalog/grid";
import { CAPTION_SIZE } from "@/components/textVariants";
import { TITLE_CONTROL } from "@/components/titleMenu";
import { statsDecadeSubject } from "@/library/routes";
import { endFlight, flights } from "@/motion/flight";
import { FlightEnd, useFlightAway } from "@/motion/FlightLayer";
import { inSight, samePlace, startSceneFlight, useSceneProgress } from "@/motion/flightScene";
import { motionDuration } from "@/motion/motionDuration";

import { RADIUS_WIDE, type OpenedBar } from "./BarChart";
import {
  COVER_LEFT,
  decadeColumnAt,
  decadeCoverTop,
  decadePieceAt,
  decadeRows,
  type DecadeRows,
} from "./decadePath";

/** The part that says where the page's rows start. */
const ROWS = "rows";

/** A decade's last two digits, as its bar's label shows them. */
export const decadeDigits = (decade: number): string => String(decade % 100).padStart(2, "0");

function Piece({ index, rows, colour }: { index: number; rows: DecadeRows; colour: string }) {
  const progress = useSceneProgress();
  const closes = useAnimatedStyle(() => decadePieceAt(progress.get(), index, rows));
  return (
    <Animated.View
      style={[
        {
          position: "absolute",
          left: COVER_LEFT,
          top: decadeCoverTop(index, rows),
          width: grid.rowCover,
          height: grid.rowCover,
          backgroundColor: colour,
        },
        closes,
      ]}
    />
  );
}

/** The bar as the flight draws it: it grows into a column of rows, then splits into their covers. */
function DecadeScene({
  flight,
  bar,
  songs,
  colour,
}: {
  flight: string;
  bar: OverlayRect;
  songs: number;
  colour: string;
}) {
  const progress = useSceneProgress();
  const { height, fontScale } = useWindowDimensions();
  const ceiling = useSafeAreaInsets().top + TITLE_CONTROL + CELL / 2;
  const landed = useSyncExternalStore(
    flights.subscribe,
    () => flights.get().get(flight)?.parts[ROWS]?.toRect,
  );
  // A list that hasn't laid out yet: under the page's period, Play and Shuffle.
  const top = landed?.bottom ?? ceiling + FOOTNOTE_LINE * fontScale + CELL * 3 + TITLE_CONTROL;
  const rows = decadeRows(songs, twoLineRowHeight(fontScale), top, height);
  const grows = useAnimatedStyle(() => decadeColumnAt(progress.get(), bar, rows, RADIUS_WIDE));
  return (
    <>
      <Animated.View
        style={[
          {
            position: "absolute",
            left: 0,
            top: 0,
            width: bar.right - bar.left,
            height: bar.bottom - bar.top,
            transformOrigin: "left top",
            backgroundColor: colour,
          },
          grows,
        ]}
      />
      {Array.from({ length: rows.count }, (_, index) => (
        <Piece key={index} index={index} rows={rows} colour={colour} />
      ))}
    </>
  );
}

/**
 * The end of the page's header, where its rows start. Until they are read, [songs] grey covers
 * hold their places.
 */
export function DecadeRowsStart({
  flight,
  songs,
  waiting,
}: {
  flight: string;
  songs: number;
  waiting: boolean;
}) {
  const { height, fontScale } = useWindowDimensions();
  const row = twoLineRowHeight(fontScale);
  // The rows fade in over them: gone at once, they would leave a frame with neither.
  const [greys, setGreys] = useState(waiting);
  useEffect(() => {
    if (waiting) return undefined;
    const covered = setTimeout(() => setGreys(false), motionDuration(2 * MOTION_MS.tabSwitch));
    return () => clearTimeout(covered);
  }, [waiting]);
  return (
    <View pointerEvents="none" className="absolute inset-x-0 bottom-0">
      <FlightEnd flight={flight} part={ROWS} style={{ height: 1 }} />
      {(waiting || greys) && (
        <View className="absolute" style={{ top: 1, left: COVER_LEFT - grid.margin }}>
          {Array.from({ length: Math.min(songs, Math.ceil(height / row)) }, (_, index) => (
            <View key={index} className="justify-center" style={{ height: row }}>
              <View
                className="bg-fill"
                style={{
                  width: grid.rowCover,
                  height: grid.rowCover,
                  borderRadius: RADIUS.row,
                }}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

/**
 * The flight from a decade's bar to its page: the bar splits into the covers of its songs, and
 * its two digits complete the page's title. Back on the way turns it round; from the page it closes
 * as usual, as a column over Taste's words and digits over its title would read as a mistake (#3358).
 */
export function useDecadeFlight() {
  const [flown, setFlown] = useState({ key: "", index: -1 });
  const last = useRef("");
  const bar = useFlightAway(flown.key, "scene", "from");
  const label = useFlightAway(flown.key, "name", "from");

  const fly = (index: number, decade: number, songs: number, opened: OpenedBar): void => {
    const place = opened.place();
    if (place === undefined || songs === 0 || !inSight(place)) return;
    // One still on its way home gives its bar back to the new one.
    if (flights.get().has(last.current)) endFlight(last.current);
    const key = startSceneFlight(statsDecadeSubject(decade), {
      ms: MOTION_MS.barToCovers,
      still: (landed) => landed === undefined && samePlace(opened.place(), place),
      draw: (flight) => (
        <DecadeScene flight={flight} bar={place} songs={songs} colour={opened.colour} />
      ),
      parts: {
        name: {
          draw: { text: decadeDigits(decade), weight: 300 },
          from: { at: opened.label, size: CAPTION_SIZE },
          window: [0.04, 0.56],
        },
        [ROWS]: { draw: { shape: "transparent" }, from: { at: place } },
      },
    });
    if (key === undefined) return;
    last.current = key;
    setFlown({ key, index });
  };

  return { away: { index: flown.index, bar, label }, fly };
}
