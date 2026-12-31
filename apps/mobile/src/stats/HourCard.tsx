import type { Ranked, StatsSong } from "@wave/client/db/statsQueries";
import { MOTION_MS, RADIUS, type OverlayRect, type QueueContext } from "@wave/core";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactElement,
} from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { Artwork } from "@/catalog/Artwork";
import { CELL, grid, twoLineRowHeight } from "@/catalog/grid";
import { ClearRowsContext } from "@/catalog/SwipeableRow";
import { useLastDefined } from "@/home/useLocalDay";
import { Crossfade } from "@/motion/Crossfade";
import { measureRectNow } from "@/motion/measureRect";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { useGlide } from "@/motion/useGlide";
import { mixedSongEntry } from "@/songs/mixedSongs";
import { RowInsetContext } from "@/songs/rowInset";
import { SongPreview } from "@/songs/SongList";
import { useThemeColor } from "@/theme/useThemeColor";

import { hourCardAt, hourCoverAt, hourRoomAt, hourRowAt, SONGS_FROM } from "./hourCardPath";
import { statsSongCover } from "./songCover";
import { useHourSongs } from "./statsHabitsRead";
import { useRankedSongRows } from "./StatsViews";
import { useHourCardInView } from "./useHourCardInView";

const PAD = CELL * 1.5;

/** An hour of the map with songs: what its card is made of. */
export interface OpenedHour {
  readonly cell: number;
  /** How many songs it lists, known before they are read. */
  readonly songs: number;
  readonly colour: string;
  /** Where its square is in the window now. */
  readonly place: () => OverlayRect | undefined;
}

const countedSong = ({ item, countedPlays }: Ranked<StatsSong>) =>
  mixedSongEntry(item, { countedPlays }, true);

/** A row of the card as it fills: nothing until its cover lands on it. */
function FillingRow({
  filled,
  index,
  children,
}: {
  filled: SharedValue<number>;
  index: number;
  children: ReactElement;
}) {
  const shows = useAnimatedStyle(() => ({ opacity: hourRowAt(filled.get(), index) }));
  return <Animated.View style={shows}>{children}</Animated.View>;
}

/** The cover of a row on its way out of the card. */
function LeavingCover({
  item,
  index,
  filled,
  width,
  height,
  row,
}: {
  item: StatsSong;
  index: number;
  filled: SharedValue<number>;
  width: number;
  height: number;
  row: number;
}) {
  const top = PAD + index * row + (row - grid.rowCover) / 2;
  const middle = { x: width / 2, y: height / 2 };
  const leaves = useAnimatedStyle(() => hourCoverAt(filled.get(), index, middle, PAD, top));
  return (
    <Animated.View style={[{ position: "absolute", left: 0, top: 0 }, leaves]}>
      <Artwork uri={statsSongCover(item)} size={grid.rowCover} radius={RADIUS.row} />
    </Animated.View>
  );
}

function HourSongs({
  cell,
  ranking,
  filled,
  filling,
  width,
  height,
  row,
}: {
  cell: number;
  ranking: readonly Ranked<StatsSong>[];
  filled: SharedValue<number>;
  /** While its covers are on their way out or back in. */
  filling: boolean;
  width: number;
  height: number;
  row: number;
}) {
  const context = useMemo((): QueueContext => ({ kind: "stats", id: `hour-${cell}` }), [cell]);
  const rows = useRankedSongRows(ranking, context);
  const decorateRow = useCallback(
    (element: ReactElement, _: Ranked<StatsSong>, index: number) => (
      <FillingRow filled={filled} index={index}>
        {element}
      </FillingRow>
    ),
    [filled],
  );
  return (
    <>
      <View style={{ padding: PAD }}>
        <RowInsetContext value={PAD * 2}>
          <ClearRowsContext value>
            <SongPreview immediate {...rows} song={countedSong} decorateRow={decorateRow} />
          </ClearRowsContext>
        </RowInsetContext>
      </View>
      {filling && (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute inset-0"
        >
          {ranking.map(({ item }, index) => (
            <LeavingCover
              key={rows.keyExtractor(ranking[index]!)}
              item={item}
              index={index}
              filled={filled}
              width={width}
              height={height}
              row={row}
            />
          ))}
        </View>
      )}
    </>
  );
}

/** Runs [value] to [goal] in the share of [ms] the rest of the way takes, after [delay]. */
const run = (
  value: SharedValue<number>,
  goal: 0 | 1,
  ms: number,
  delay: number,
  landed: () => void,
): void => {
  const timing = {
    ...timingConfig(ms * Math.abs(goal - value.get())),
    // Linear: what follows it eases by itself, so the way back is the same way.
    easing: Easing.linear,
  };
  const move = withTiming(goal, timing, (finished) => {
    if (finished) scheduleOnRN(landed);
  });
  value.set(delay > 0 ? withDelay(delay, move) : move);
};

/** The card while there is one, from the tap until it is back in its square. */
function Opened({
  hour,
  open,
  width,
  slot,
  onGone,
}: {
  hour: OpenedHour;
  open: boolean;
  width: number;
  /** Where the card's room begins, in the window. */
  slot: () => OverlayRect | undefined;
  onGone: () => void;
}) {
  const reduced = useReducedMotion();
  const { fontScale } = useWindowDimensions();
  const ground = useThemeColor("fill");
  const row = twoLineRowHeight(fontScale);
  const { cell, colour } = hour;
  const read = useHourSongs(cell);
  const drawn = useLastDefined(
    useMemo(() => (read === undefined ? undefined : { cell, songs: read }), [cell, read]),
  );
  const count = drawn?.cell === cell ? drawn.songs.length : hour.songs;
  const height = count === 0 ? 0 : count * row + PAD * 2;
  const tall = useGlide(height, MOTION_MS.skipIn);
  const opened = useSharedValue(reduced ? 1 : 0);
  const filled = useSharedValue(reduced ? 1 : 0);
  const square = useSharedValue<OverlayRect>({ left: 0, top: 0, right: width, bottom: 0 });
  const [full, setFull] = useState(false);
  if (full && !open) setFull(false);
  const landed = useCallback(() => setFull(true), []);

  // It leaves from the square tapped, and goes home to the one tapped last, wherever they are.
  const latest = useRef(hour);
  useLayoutEffect(() => {
    latest.current = hour;
  }, [hour]);
  const place = useCallback(() => latest.current.place(), []);
  const onRoom = useHourCardInView({ open, cell, height, slot, square: place });
  const started = useRef(0);
  useLayoutEffect(() => {
    if (reduced) {
      if (!open) onGone();
      return;
    }
    const at = slot();
    const from = place();
    if (at !== undefined && from !== undefined)
      square.set({
        left: from.left - at.left,
        top: from.top - at.top,
        right: from.right - at.left,
        bottom: from.bottom - at.top,
      });
    const ms = motionDuration(MOTION_MS.hourToCard);
    started.current = Date.now();
    run(opened, open ? 1 : 0, ms, 0, open ? () => {} : onGone);
  }, [open, reduced, slot, place, square, opened, onGone]);

  // The covers wait for the read and for the card to be large enough to hold them.
  const ready = drawn !== undefined;
  useEffect(() => {
    if (reduced || !ready) return;
    const ms = motionDuration(MOTION_MS.hourToCard);
    const wait = filled.get() > 0 ? 0 : started.current + ms * SONGS_FROM - Date.now();
    if (open) run(filled, 1, ms * (1 - SONGS_FROM), wait, landed);
    else run(filled, 0, ms * (1 - SONGS_FROM), 0, () => {});
  }, [open, ready, reduced, filled, landed]);

  const room = useAnimatedStyle(() => ({ height: tall.get() * hourRoomAt(opened.get()) }));
  const panel = useAnimatedStyle(() => {
    const { card, ...box } = hourCardAt(opened.get(), square.get(), width, tall.get());
    return { ...box, backgroundColor: interpolateColor(card, [0, 1], [colour, ground]) };
  });
  return (
    <Animated.View
      pointerEvents={open ? "auto" : "none"}
      importantForAccessibility={open ? "auto" : "no-hide-descendants"}
      onLayout={onRoom}
      style={room}
    >
      <Animated.View pointerEvents="none" style={[{ position: "absolute" }, panel]} />
      {drawn !== undefined && drawn.songs.length > 0 && (
        <View className="absolute left-0 right-0 top-0">
          <Crossfade swapKey={String(drawn.cell)} duration={MOTION_MS.tabSwitch}>
            <HourSongs
              cell={drawn.cell}
              ranking={drawn.songs}
              filled={filled}
              filling={!full && !reduced}
              width={width}
              height={drawn.songs.length * row + PAD * 2}
              row={row}
            />
          </Crossfade>
        </View>
      )}
    </Animated.View>
  );
}

/**
 * The songs played most in the hour tapped, in a card its square grows into under the map (#3324).
 * It opens at the tap with the room they need, and their covers come out of it once they are read.
 * Another [hour] trades them in place; none takes the card back into the square.
 */
export function HourCard({ hour }: { hour: OpenedHour | null }) {
  const [shown, setShown] = useState(hour);
  if (hour !== null && hour !== shown) setShown(hour);
  const [width, setWidth] = useState(useWindowDimensions().width - grid.margin * 2);
  const top = useRef<ComponentRef<typeof View>>(null);
  const slot = useCallback(() => measureRectNow(top.current), []);
  const gone = useCallback(() => setShown(null), []);
  return (
    <View>
      {/* A line to measure from: the room itself has no height yet. */}
      <View
        ref={top}
        collapsable={false}
        className="absolute left-0 right-0 top-0 h-px"
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      />
      {shown !== null && (
        <Opened hour={shown} open={hour !== null} width={width} slot={slot} onGone={gone} />
      )}
    </View>
  );
}
