import { MOTION_MS, restOfName } from "@wave/core";
import type { makeExternalStore } from "@wave/client/externalStore";
import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { StyleSheet, View } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { CELL, grid } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { useLocalisation } from "@/localisation/localisation";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { enterContent } from "@/motion/MotionSlot";
import { Press } from "@/motion/Press";
import { WaveNative } from "@/native/waveNative";

/** The artist Search thinks is being typed, from the results; the field alone follows it. */
export type Completions = ReturnType<typeof makeExternalStore<string | null>>;

/** Under Android's own slop, past which the field would take the finger for its caret. */
const SWIPE_STARTS = 6;
/** How far right a swipe completes the name, in dp. */
const SWIPE_TAKES = CELL * 5;

/** Spaces at the end of a text or the start of the next, kept at their width. */
const spaced = (words: string): string => words.replaceAll(" ", "\u00a0");

/**
 * Whether the keyboard is drafting other letters than those in the field, asked after each change
 * so that no key waits. Until it first answers it counts as so.
 */
const useKeyboardConverts = (typed: string, wanted: boolean): boolean => {
  const [converts, setConverts] = useState(true);
  useEffect(() => {
    if (!wanted) return undefined;
    let current = true;
    const answer = async (): Promise<void> => {
      const next = (await WaveNative.keyboardConverts?.().catch(() => true)) ?? false;
      if (current) setConverts(next);
    };
    void answer();
    return () => {
      current = false;
    };
  }, [typed, wanted]);
  return converts;
};

/**
 * Search's field ([children]) with the rest of the likeliest artist's name dimmed after what is
 * [typed] (#3339). A tap on it or a swipe right writes the name in; nothing else ever does.
 */
export function ArtistCompletion({
  typed,
  completions,
  ready,
  onTake,
  children,
}: {
  typed: string;
  completions: Completions;
  /** The field has the keyboard, and its caret rests at the end of the text. */
  ready: boolean;
  onTake: (name: string) => void;
  /** The field, its own words unseen while the taken name is written over them. */
  children: (unseen: boolean) => ReactNode;
}) {
  const { strings } = useLocalisation();
  const reduced = useReducedMotion();
  const name = useSyncExternalStore(completions.subscribe, completions.get);
  const rest = name === null ? null : restOfName(typed, name);
  const converts = useKeyboardConverts(typed, rest !== null);
  const [taken, setTaken] = useState<{ readonly start: string; readonly name: string } | null>(
    null,
  );
  const written = useSharedValue(0);
  const offered = ready && !converts && rest !== null && name !== null ? { name, rest } : null;
  const take = (): void => {
    if (offered === null) return;
    onTake(offered.name);
    if (reduced) return;
    setTaken({ start: offered.name.slice(0, -offered.rest.length), name: offered.name });
    written.set(0);
    written.set(
      withTiming(
        1,
        { ...timingConfig(motionDuration(MOTION_MS.nameCompleted)), easing: Easing.linear },
        (finished) => {
          if (finished) scheduleOnRN(setTaken, null);
        },
      ),
    );
  };
  const swipe = usePanGesture({
    enabled: offered !== null,
    activeOffsetX: SWIPE_STARTS,
    failOffsetX: -SWIPE_STARTS,
    failOffsetY: [-CELL, CELL],
    onDeactivate: (event) => {
      "worklet";
      if (!event.canceled && event.translationX >= SWIPE_TAKES) scheduleOnRN(take);
    },
  });
  // Typing on shows the field's own text at once.
  const writing = taken !== null && taken.name === typed ? taken : null;
  return (
    <GestureDetector gesture={swipe}>
      <View style={styles.field}>
        {children(writing !== null)}
        {writing !== null ? (
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={styles.over}
          >
            <Text variant="body" verbatim numberOfLines={1} style={styles.typed}>
              {spaced(writing.start)}
            </Text>
            <Written rest={writing.name.slice(writing.start.length)} at={written} />
          </View>
        ) : offered !== null ? (
          <View pointerEvents="box-none" style={styles.over}>
            <Text
              variant="body"
              verbatim
              numberOfLines={1}
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no"
              style={[styles.typed, styles.unseen]}
            >
              {spaced(typed)}
            </Text>
            <Animated.View key={offered.name} entering={enterContent} style={styles.rest}>
              <Press
                onPress={take}
                accessibilityRole="button"
                accessibilityLabel={strings.playbackText.completeWithValue(offered.name)}
                hitSlop={{ right: CELL * 2 }}
                className="justify-center"
                style={{ height: grid.row }}
              >
                <Text variant="body" tone="secondary" verbatim numberOfLines={1}>
                  {spaced(offered.rest)}
                </Text>
              </Press>
            </Animated.View>
          </View>
        ) : null}
      </View>
    </GestureDetector>
  );
}

/** The rest of a taken name, turning from dimmed to ink from its first letter on. */
function Written({ rest, at }: { rest: string; at: ReturnType<typeof useSharedValue<number>> }) {
  const [width, setWidth] = useState(0);
  const ink = useAnimatedStyle(() => ({ width: width * at.get() }));
  return (
    <View style={styles.rest} onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}>
      <Text variant="body" tone="secondary" verbatim numberOfLines={1}>
        {spaced(rest)}
      </Text>
      <Animated.View style={[styles.ink, ink]}>
        <Text variant="body" verbatim numberOfLines={1} style={{ width }}>
          {spaced(rest)}
        </Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { flex: 1 },
  over: { ...StyleSheet.absoluteFill, flexDirection: "row", alignItems: "center" },
  typed: { flexShrink: 0 },
  unseen: { opacity: 0 },
  rest: { flexShrink: 1 },
  ink: { position: "absolute", left: 0, top: 0, bottom: 0, overflow: "hidden" },
});
