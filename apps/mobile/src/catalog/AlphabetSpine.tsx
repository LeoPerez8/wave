import {
  spineKind,
  spineLabel,
  spineName,
  spinePlacement,
  spineStep,
  type IndexEntry,
  MOTION_MS,
  RADIUS,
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
import { Text } from "@/components/Text";
import { Glass } from "@/glass/Glass";
import { ENTRY } from "@/motion/entry";

import { spineLetterChange } from "./spineLetterChange";

import { CELL, grid } from "./grid";
import { useLocalisation } from "@/localisation/localisation";

/** Spine type's line height: a drawn letter needs this much of the spine. */
const LABEL_HEIGHT = 14;
/** Spine letters grow with the system font size up to this, then thin out instead. */
const MAX_FONT_SCALE = 1.3;
/** A place's width, for a drawn year or month at that size: it reaches past the letters' column on both sides. */
const PLACE_WIDTH = CELL * 5;
/** The plate beside the finger: a letter's square, as wide as a date needs. */
const PLATE = CELL * 10;
/** The plate's type: a month in full takes a smaller one than a year. */
const PLATE_TEXT = { letters: "index", years: "title1", months: "title2" } as const;
/** The plate sits this far left of the spine's touch target, clear of the thumb. */
const PLATE_GAP = CELL * 2;
/**
 * The plate's fade, at its final size: no zoom under its glass, as on a floating card (#1647).
 * It keeps running with reduce motion on, as dialogs do.
 */
const FADE = { easing: ENTRY.ease, reduceMotion: ReduceMotion.Never } as const;

type Props = {
  /** `nativeID` of the view around the list, which the plate's glass shows through (`Spine`). */
  backdropId: string;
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
 * plate is on screen, its fade out included: its glass is mounted only then, so a scroll with the
 * plate hidden records no backdrop.
 */
type Chosen = {
  readonly letter: string | null;
  readonly held: boolean;
  readonly plate: boolean;
};

/**
 * Wave's signature move: a thin, tracked A–Z spine on the right edge, every
 * letter in a fixed place; a list sorted by date has its years or months there (#2660). Dragging it sets the letter in a glass plate beside the
 * finger, jumps the list there with a haptic tick per letter, and leaves the
 * list in view underneath.
 */
export function AlphabetSpine({
  backdropId,
  entries,
  onJump,
  topRow,
  headHeight = 0,
  scroll,
}: Props) {
  const { strings, language } = useLocalisation();
  const chromeInset = useChromeInset();
  const { fontScale } = useWindowDimensions();
  const [space, setSpace] = useState(0);
  const [chosen, setChosen] = useState<Chosen>({ letter: null, held: false, plate: false });
  const heldLetter = useSharedValue<string | null>(null);

  const { layout, top } = useMemo(
    () =>
      spinePlacement(entries, {
        space,
        padding: CELL * 2,
        head: scroll === undefined ? headHeight : 0,
        slotHeight: grid.spineSlot,
        labelHeight: LABEL_HEIGHT * Math.min(fontScale, MAX_FONT_SCALE),
      }),
    [entries, space, fontScale, headHeight, scroll],
  );
  const kind = spineKind(entries);
  const labels = useMemo(
    () => layout.slots.map((slot) => (slot.label ? spineLabel(slot.letter, language) : null)),
    [layout, language],
  );
  // The plate follows the finger without crossing to JavaScript.
  const fingerY = useSharedValue(0);
  const shown = useSharedValue(0);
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
      setChosen({ letter: entry.letter, held: true, plate: true });
      void Haptics.selectionAsync();
      onJump(entry);
    },
    [onJump],
  );
  const release = useCallback(() => {
    setChosen((current) => ({ ...current, held: false }));
  }, []);
  // Not while a finger took the spine again as the plate faded.
  const hidePlate = useCallback(() => {
    setChosen((current) => (current.held ? current : { ...current, plate: false }));
  }, []);
  const moveOnUI = (y: number) => {
    "worklet";
    fingerY.set(y);
    const entry = spineLetterChange(layout, y, heldLetter.get());
    if (entry === undefined) return;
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
      shown.set(withTiming(1, { duration: MOTION_MS.tap, ...FADE }));
      moveOnUI(y);
    },
    onUpdate: (event) => {
      "worklet";
      const y = event.y - CELL;
      moveOnUI(y);
    },
    onFinalize: () => {
      "worklet";
      // Out in half the time it came in, so the rows it lands on are clear at once.
      shown.set(
        withTiming(0, { duration: MOTION_MS.tap / 2, ...FADE }, (finished) => {
          "worklet";
          if (finished === true) scheduleOnRN(hidePlate);
        }),
      );
      heldLetter.set(null);
      // Once the plate is gone, so it never moves with the spine.
      heldAt.set(
        withDelay(
          MOTION_MS.tap / 2,
          withTiming(LOOSE, { duration: 0, reduceMotion: ReduceMotion.Never }),
          ReduceMotion.Never,
        ),
      );
      scheduleOnRN(release);
    },
  });

  const railHeight = layout.height + CELL * 2;
  const plateStyle = useAnimatedStyle(() => {
    const top = Math.min(
      Math.max(0, railHeight - PLATE),
      Math.max(0, fingerY.get() + CELL - PLATE / 2),
    );
    return { opacity: shown.get(), transform: [{ translateY: top }] };
  });

  const step = (direction: 1 | -1) => {
    const entry = spineStep(entries, topRow(), direction, chosen.letter);
    if (entry === undefined) return;
    setChosen({ letter: entry.letter, held: false, plate: false });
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
        <Animated.View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          className="absolute items-center justify-center"
          style={[
            { top: 0, right: grid.spineHit + PLATE_GAP, minWidth: PLATE, height: PLATE },
            kind !== "letters" && styles.datePlate,
            plateStyle,
          ]}
        >
          {chosen.plate && chosen.letter !== null && (
            <>
              {/* The list has no ground of its own: this keeps its sharp rows from showing through the glass. */}
              <View
                className="bg-background"
                style={[StyleSheet.absoluteFill, { borderRadius: RADIUS.overlay }]}
              />
              <Glass backdropId={backdropId} cornerRadius={RADIUS.overlay} />
              <Text variant={PLATE_TEXT[kind]} allowFontScaling={false} numberOfLines={1}>
                {spineName(chosen.letter, language)}
              </Text>
            </>
          )}
        </Animated.View>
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
            {layout.slots.map((slot, place) => (
              <Mark
                key={slot.letter}
                label={labels[place] ?? null}
                active={slot.letter === active}
                height={layout.slotHeight}
              />
            ))}
          </View>
        </GestureDetector>
      </Animated.View>
    </View>
  );
}

/** One place on the spine: its letter or date, or a dot when it isn't drawn. */
const Mark = memo(function Mark({
  label,
  active,
  height,
}: {
  label: string | null;
  active: boolean;
  height: number;
}) {
  return (
    <View className="items-center justify-center" style={[styles.place, { height }]}>
      {label !== null ? (
        <Text
          variant="spine"
          tone={active ? "accent" : "secondary"}
          maxFontSizeMultiplier={MAX_FONT_SCALE}
          className="text-center"
        >
          {label}
        </Text>
      ) : (
        <View className={active ? "bg-accent" : "bg-secondary"} style={styles.dot} />
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  rail: { paddingVertical: CELL, alignSelf: "flex-end" },
  place: { width: PLACE_WIDTH, alignSelf: "center" },
  datePlate: { paddingHorizontal: CELL * 2 },
  dot: { width: CELL / 4, height: CELL / 4 },
});
