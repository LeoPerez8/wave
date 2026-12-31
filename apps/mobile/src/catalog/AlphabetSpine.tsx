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
import { memo, useCallback, useEffect, useMemo, useState } from "react";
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
import { SpineBubble } from "./SpineBubble";
import { SpineChange } from "./SpineChange";
import { spineLetterChange, spinePlaceOf } from "./spineLetterChange";
import { makeSpineScrub } from "./spineScrub";
import { SPINE_MAX_FONT_SCALE, SPINE_PLACE_WIDTH, SpineWord } from "./SpineWord";

/** Spine type's line height: a drawn letter needs this much of the spine. */
const LABEL_HEIGHT = 14;
/** The bubble leaves in half the time it came in, so the rows it lands on are clear at once. */
const CLOSE_MS = MOTION_MS.tap / 2;

type Props = {
  /** The list's letters, years or months (Core `spineEntries`, `dateSpineEntries`), each with the row it starts on. */
  entries: readonly IndexEntry[];
  /** Jump the list to that row, as the finger rests or lifts (`makeSpineScrub`), and say when it is there. */
  onJump: (entry: IndexEntry, landed?: () => void) => void;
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
 * What the spine shows: the place last chosen, whether a finger holds it, and whether its bubble is
 * on screen, its way out included: it is mounted only then. It changes as a finger comes and goes,
 * never as it moves.
 */
type Chosen = {
  readonly letter: string | null;
  readonly held: boolean;
  readonly bubble: boolean;
};

/**
 * Wave's signature move: a thin, tracked A–Z spine on the right edge, every
 * letter in a fixed place; a list sorted by date has its years or months there (#2660). Dragging it shows the
 * place under the finger in a bubble beside it, with a haptic tick per letter, and the list follows.
 */
export function AlphabetSpine({ entries, onJump, topRow, headHeight = 0, scroll }: Props) {
  const { strings, language } = useLocalisation();
  const chromeInset = useChromeInset();
  const { fontScale } = useWindowDimensions();
  const [space, setSpace] = useState(0);
  const [chosen, setChosen] = useState<Chosen>({ letter: null, held: false, bubble: false });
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
  const words = useMemo(
    () => layout.slots.map((slot) => spineName(slot.letter, language)),
    [layout, language],
  );
  // The bubble follows the finger without crossing to JavaScript.
  const finger = useSharedValue(0);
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
  const [scrub] = useState(() => makeSpineScrub(() => void Haptics.selectionAsync()));
  useEffect(() => scrub.stop, [scrub]);
  const take = useCallback(() => {
    setChosen((current) => ({ ...current, held: true, bubble: true }));
  }, []);
  const hear = useCallback(
    (entry: IndexEntry) => scrub.hear((landed) => onJump(entry, landed)),
    [scrub, onJump],
  );
  const release = useCallback(
    (letter: string | null) => {
      scrub.lift();
      setChosen((current) => ({ ...current, letter: letter ?? current.letter, held: false }));
    },
    [scrub],
  );
  // Not while a finger took the spine again as the bubble left.
  const dropBubble = useCallback(() => {
    setChosen((current) => (current.held ? current : { ...current, bubble: false }));
  }, []);
  const moveOnUI = (y: number) => {
    "worklet";
    finger.set(y + CELL);
    const entry = spineLetterChange(layout, y, heldLetter.get());
    if (entry === undefined) return;
    place.set(spinePlaceOf(layout, entry.letter));
    heldLetter.set(entry.letter);
    scheduleOnRN(hear, entry);
  };

  const pan = usePanGesture({
    minDistance: 0,
    onBegin: (event) => {
      "worklet";
      const y = event.y - CELL;
      heldLetter.set(null);
      heldAt.set(followed.get());
      scheduleOnRN(take);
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
      const letter = heldLetter.get();
      heldLetter.set(null);
      // Before the bubble leaves, which may be at once: `dropBubble` leaves a held spine's.
      scheduleOnRN(release, letter);
      // Once the bubble has gone, so it never moves with the spine.
      heldAt.set(
        withDelay(
          layoutDuration(CLOSE_MS),
          withTiming(LOOSE, { duration: 0, reduceMotion: ReduceMotion.Never }),
          ReduceMotion.Never,
        ),
      );
      open.set(
        withTiming(
          0,
          { ...timingConfig(layoutDuration(CLOSE_MS)), easing: ENTRY.ease },
          (finished) => {
            "worklet";
            if (finished === true) scheduleOnRN(dropBubble);
          },
        ),
      );
    },
  });

  const railHeight = layout.height + CELL * 2;
  const step = (direction: 1 | -1) => {
    const entry = spineStep(entries, topRow(), direction, chosen.letter);
    if (entry === undefined) return;
    setChosen({ letter: entry.letter, held: false, bubble: false });
    onJump(entry);
    AccessibilityInfo.announceForAccessibility(spineName(entry.letter, language));
  };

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
                  height={layout.slotHeight}
                />
              ))}
            </SpineChange>
          </View>
        </GestureDetector>
        {chosen.bubble ? (
          <SpineBubble
            words={words}
            kind={kind}
            height={railHeight}
            place={place}
            finger={finger}
            open={open}
            mounted={mounted}
            held={heldLetter}
            drop={dropBubble}
          />
        ) : null}
      </Animated.View>
    </View>
  );
}

/** One place on the spine: its letter or date, or a dot when it isn't drawn. */
const Mark = memo(function Mark({ label, height }: { label: string | null; height: number }) {
  return (
    <View className="items-center justify-center" style={[styles.place, { height }]}>
      {label === null ? (
        <View className="bg-secondary" style={styles.dot} />
      ) : (
        <SpineWord>{label}</SpineWord>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  rail: { paddingVertical: CELL, alignSelf: "flex-end" },
  place: { width: SPINE_PLACE_WIDTH, alignSelf: "center" },
  dot: { width: CELL / 4, height: CELL / 4 },
});
