import {
  spineKind,
  spineLabel,
  spineName,
  spinePlacement,
  spineStep,
  type IndexEntry,
  MOTION_MS,
} from "@wave/core";
import * as Haptics from "expo-haptics";
import { memo, useCallback, useMemo, useState } from "react";
import { AccessibilityInfo, StyleSheet, useWindowDimensions, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  ReduceMotion,
  type SharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { useChromeInset } from "@/chrome/chrome";
import { useLocalisation } from "@/localisation/localisation";
import { ENTRY } from "@/motion/entry";
import { layoutDuration, timingConfig } from "@/motion/motionDuration";

import { CELL, grid } from "./grid";
import { SpineChange } from "./SpineChange";
import { spineCurve } from "./spineCurve";
import { SpineCurveLayer } from "./SpineCurveLayer";
import { spineLetterChange, spinePlaceOf } from "./spineLetterChange";
import { SPINE_MAX_FONT_SCALE, SPINE_PLACE_WIDTH, SpineWord } from "./SpineWord";

/** Spine type's line height: a drawn letter needs this much of the spine. */
const LABEL_HEIGHT = 14;
/** The curve gliding from one place to the next, and closing: short, so it keeps up with the finger. */
const GLIDE_MS = MOTION_MS.tap / 2;

type Props = {
  /** The list's letters, years or months (Core `spineEntries`, `dateSpineEntries`), each with the row it starts on. */
  entries: readonly IndexEntry[];
  /** Called once per letter change; jump the list to that row. */
  onJump: (entry: IndexEntry) => void;
  /** The row at the top of the list on screen, where screen-reader steps start from. */
  topRow: () => number;
  /**
   * The list head's height (`SpineHead`), which spans the page and holds controls up to its
   * margin: the spine starts right under it (Core's `spinePlacement`, #2384).
   */
  headHeight?: number | undefined;
  /**
   * The list's scroll, for a head that leaves too little room under it (a playlist's cover): the
   * spine then goes up with the head and stops at the list's top, with that whole height to fill.
   */
  scroll?: SharedValue<number> | undefined;
};

/** Nothing holds the spine in place: it follows its head. */
const LOOSE = -1;

/**
 * What the spine shows: the place last chosen, whether a finger still holds it, and whether the
 * curve is on screen, its way back included: it is mounted only then, so a spine at rest animates
 * nothing.
 */
type Chosen = {
  readonly letter: string | null;
  readonly held: boolean;
  readonly curved: boolean;
};

/**
 * Wave's signature move: a thin, tracked A–Z spine on the right edge, every
 * letter in a fixed place; a list sorted by date has its years or months there (#2660). Dragging it draws the places near the finger out in a
 * curve, the chosen one large and clear of the finger, and jumps the list there with a haptic tick
 * per letter.
 */
export function AlphabetSpine({ entries, onJump, topRow, headHeight = 0, scroll }: Props) {
  const { strings, language } = useLocalisation();
  const chromeInset = useChromeInset();
  const { fontScale, width } = useWindowDimensions();
  const [space, setSpace] = useState(0);
  const [chosen, setChosen] = useState<Chosen>({ letter: null, held: false, curved: false });
  const heldLetter = useSharedValue<string | null>(null);

  const labelHeight = LABEL_HEIGHT * Math.min(fontScale, SPINE_MAX_FONT_SCALE);
  const { layout, top } = useMemo(
    () =>
      spinePlacement(entries, {
        space,
        padding: CELL * 2,
        head: scroll === undefined ? headHeight : 0,
        slotHeight: grid.spineSlot,
        labelHeight,
      }),
    [entries, space, labelHeight, headHeight, scroll],
  );
  const kind = spineKind(entries);
  /** Each place's word, drawn at rest or not; null for a letter the list doesn't have. */
  const labels = useMemo(
    () =>
      layout.slots.map((slot) =>
        slot.target.letter === slot.letter ? spineLabel(slot.letter, language) : null,
      ),
    [layout, language],
  );
  const characters = Math.max(1, ...labels.map((label) => label?.length ?? 0));
  const { slotHeight } = layout;
  const curve = useMemo(
    () =>
      spineCurve({
        characters,
        labelHeight,
        slotHeight,
        room: width - grid.spineInset - grid.spine / 2,
      }),
    [characters, labelHeight, slotHeight, width],
  );
  // The curve follows the finger without crossing to JavaScript.
  const place = useSharedValue(0);
  const open = useSharedValue(0);
  const mounted = useSharedValue(false);
  // Where a finger took the spine: a jump scrolls the head away, and the places stay under the
  // finger until it lifts.
  const heldAt = useSharedValue(LOOSE);
  const followed = useDerivedValue(() => {
    if (scroll === undefined) return 0;
    return heldAt.get() === LOOSE ? Math.max(0, headHeight - scroll.get()) : heldAt.get();
  }, [scroll, headHeight]);
  const followStyle = useAnimatedStyle(() => ({ transform: [{ translateY: followed.get() }] }));
  const move = useCallback(
    (entry: IndexEntry) => {
      setChosen({ letter: entry.letter, held: true, curved: true });
      void Haptics.selectionAsync();
      onJump(entry);
    },
    [onJump],
  );
  const release = useCallback(() => {
    setChosen((current) => ({ ...current, held: false }));
  }, []);
  // Not while a finger took the spine again as the curve closed.
  const dropCurve = useCallback(() => {
    setChosen((current) => (current.held ? current : { ...current, curved: false }));
  }, []);
  const moveOnUI = (y: number) => {
    "worklet";
    const before = heldLetter.get();
    const entry = spineLetterChange(layout, y, before);
    if (entry === undefined) return;
    const next = spinePlaceOf(layout, entry.letter);
    place.set(before === null ? next : withTiming(next, timingConfig(layoutDuration(GLIDE_MS))));
    heldLetter.set(entry.letter);
    scheduleOnRN(move, entry);
  };

  const pan = usePanGesture({
    minDistance: 0,
    onBegin: (event) => {
      "worklet";
      const y = event.y - CELL;
      heldLetter.set(null);
      heldAt.set(followed.get());
      moveOnUI(y);
      // One still there opens again from where it is; a new one opens as it mounts.
      if (mounted.get()) open.set(withTiming(1, timingConfig(layoutDuration(MOTION_MS.tap))));
    },
    onUpdate: (event) => {
      "worklet";
      const y = event.y - CELL;
      moveOnUI(y);
    },
    onFinalize: () => {
      "worklet";
      heldLetter.set(null);
      // Before the curve closes, which may be at once: `dropCurve` leaves a held spine's curve.
      scheduleOnRN(release);
      // Once the curve has closed, so it never moves with the spine.
      heldAt.set(
        withDelay(
          layoutDuration(GLIDE_MS),
          withTiming(LOOSE, { duration: 0, reduceMotion: ReduceMotion.Never }),
          ReduceMotion.Never,
        ),
      );
      // Out in half the time it came in, so the rows it lands on are clear at once.
      open.set(
        withTiming(
          0,
          { ...timingConfig(layoutDuration(GLIDE_MS)), easing: ENTRY.ease },
          (finished) => {
            "worklet";
            if (finished === true) scheduleOnRN(dropCurve);
          },
        ),
      );
    },
  });

  const railHeight = layout.height + CELL * 2;
  const step = (direction: 1 | -1) => {
    const entry = spineStep(entries, topRow(), direction, chosen.letter);
    if (entry === undefined) return;
    setChosen({ letter: entry.letter, held: false, curved: false });
    onJump(entry);
    AccessibilityInfo.announceForAccessibility(spineName(entry.letter, language));
  };

  const active = chosen.held ? chosen.letter : null;
  const current = chosen.letter ?? entries[0]?.letter ?? "";

  return (
    <View
      pointerEvents="box-none"
      className="absolute"
      style={{ top: 0, bottom: chromeInset, right: grid.spineInset, left: 0, paddingTop: top }}
      onLayout={(event) => setSpace(event.nativeEvent.layout.height)}
    >
      <Animated.View pointerEvents="box-none" style={[{ height: railHeight }, followStyle]}>
        <GestureDetector gesture={pan}>
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={strings.library.spineLabels[kind]}
            accessibilityHint={strings.library.spineHints[kind]}
            accessibilityValue={{ text: spineName(current, language) }}
            accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
            onAccessibilityAction={(event) =>
              step(event.nativeEvent.actionName === "increment" ? 1 : -1)
            }
            // The touch target is wider than the drawn spine (48dp minimum).
            style={[styles.rail, { width: grid.spineHit, paddingLeft: grid.spineHit - grid.spine }]}
          >
            <SpineChange layout={layout} labels={labels}>
              {layout.slots.map((slot, index) => (
                <Mark
                  key={slot.letter}
                  label={slot.label ? (labels[index] ?? null) : null}
                  away={chosen.curved}
                  active={slot.letter === active}
                  height={slotHeight}
                />
              ))}
            </SpineChange>
          </View>
        </GestureDetector>
        {chosen.curved ? (
          <SpineCurveLayer
            layout={layout}
            labels={labels}
            chosen={active}
            curve={curve}
            characters={characters}
            labelHeight={labelHeight}
            place={place}
            open={open}
            mounted={mounted}
            held={heldLetter}
            drop={dropCurve}
          />
        ) : null}
      </Animated.View>
    </View>
  );
}

/** One place on the spine: its letter or date, or a dot when it isn't drawn. */
const Mark = memo(function Mark({
  label,
  away,
  active,
  height,
}: {
  label: string | null;
  /** The curve is drawing the words. */
  away: boolean;
  active: boolean;
  height: number;
}) {
  return (
    <View className="items-center justify-center" style={[styles.place, { height }]}>
      {label === null ? (
        <View className={active ? "bg-accent" : "bg-secondary"} style={styles.dot} />
      ) : away ? null : (
        <SpineWord active={active}>{label}</SpineWord>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  rail: { paddingVertical: CELL, alignSelf: "flex-end" },
  place: { width: SPINE_PLACE_WIDTH, alignSelf: "center" },
  dot: { width: CELL / 4, height: CELL / 4 },
});
