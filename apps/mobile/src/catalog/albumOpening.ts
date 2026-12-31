import { MOTION_MS } from "@wave/core";
import { useCallback, useMemo, useState } from "react";
import { useWindowDimensions } from "react-native";
import { useSharedValue, withTiming } from "react-native-reanimated";

import { useOverlayHeaderHeight } from "@/components/ScreenHeader";
import { useLatchedFor } from "@/lib/latched";
import { useScreenSettled } from "@/lib/screenTiming";
import { flights } from "@/motion/flight";
import { useFlightLanded } from "@/motion/FlightLayer";
import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { rowsFilling, STAGED_ROWS_PER_FRAME, type OpeningRows } from "@/songs/stagedRows";

import { songRowHeight } from "./grid";

/** The least an album's head takes over its rows: its cover, Play and Shuffle, and their gaps. */
const LEAST_HEAD = 175;

/** The rows in sight under an album's head. */
const useRoomForRows = (): number => {
  const { height, fontScale } = useWindowDimensions();
  const top = useOverlayHeaderHeight();
  return Math.max(
    STAGED_ROWS_PER_FRAME,
    Math.ceil((height - top - LEAST_HEAD) / songRowHeight(true, fontScale)),
  );
};

/**
 * What an album's page mounts while it opens (#3358): the rows a screen has room for, and nothing
 * under them until the page is at rest or a finger scrolls it.
 *
 * - From a card: four rows in the first frame, so the slide starts soon, then four a frame. Those
 *   that follow the first four come together, in one short fade.
 * - Brought by a [flight]: all of them in the first commit, before it leaves. Nothing renders while
 *   it moves.
 *
 * Give the list [rows], each row [styleOf] its key, and call [release] as a finger scrolls.
 */
export function useAlbumOpening<T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  flight: string,
) {
  const most = useRoomForRows();
  const [scrolled, setScrolled] = useState(false);
  const rested = useLatchedFor("", useScreenSettled() || scrolled);
  const [flies] = useState(() => flights.get().has(flight));
  const [later] = useState<ReadonlySet<string>>(
    () => new Set(flies ? [] : items.slice(STAGED_ROWS_PER_FRAME, most).map(keyOf)),
  );
  const opacity = useSharedValue(motionDuration(1) === 0 ? 1 : 0);
  const fading = useMemo(() => ({ opacity }), [opacity]);
  const drawn = useCallback(
    () => opacity.set(withTiming(1, timingConfig(motionDuration(MOTION_MS.tabSwitch)))),
    [opacity],
  );
  const rows = useMemo(
    () => ({ first: flies ? most : STAGED_ROWS_PER_FRAME, most, holds: !rested, drawn }),
    [flies, most, rested, drawn],
  );
  const styleOf = useCallback(
    (key: string) => (later.has(key) ? fading : undefined),
    [later, fading],
  );
  const release = useCallback(() => setScrolled(true), []);
  return { rows, styleOf, release };
}

/**
 * The rows of a page that [flight] opens: those in sight in the first commit, and the rest once it
 * has landed or a finger scrolls. The flight waits for each of them, so none is mounted under the
 * window: of its [count] rows, each at least [heightOf] its place tall, those that fill what the
 * page leaves under the least it draws [above] them. Undefined without a flight, which leaves the
 * list to come a few rows a frame.
 */
export function useFlightRows(
  flight: string,
  above: number,
  count: number,
  heightOf: (index: number) => number,
) {
  const [flies] = useState(() => flights.get().has(flight));
  const [scrolled, setScrolled] = useState(false);
  const holds = !useFlightLanded(flight) && !scrolled;
  const { height } = useWindowDimensions();
  const most = flies ? rowsFilling(height - above, count, heightOf) : count;
  const rows = useMemo(
    (): OpeningRows | undefined => (flies ? { first: most, most, holds } : undefined),
    [flies, most, holds],
  );
  const release = useCallback(() => setScrolled(true), []);
  return { rows, release };
}
