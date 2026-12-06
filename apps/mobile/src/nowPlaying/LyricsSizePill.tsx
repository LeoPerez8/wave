import { CELL } from "@/catalog/grid";
import { BACKDROP } from "@/chrome/chrome";
import { Text } from "@/components/Text";
import { Glass } from "@/glass/Glass";
import { useLocalisation } from "@/localisation/localisation";
import { MOTION_MS } from "@wave/core";
import { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

/**
 * What the size pill shows, set by the pinch on the UI thread: the
 * percentage now, whether the fingers are still down, and the percentage the
 * pinch started at. A new object each change, never mutated.
 */
export interface LyricsSizePillState {
  readonly percent: number;
  readonly holding: boolean;
  readonly from: number;
}

/** The pill's least size, in dp: as wide as "200%" at the normal font size, so it holds its width mid-pinch. */
const MIN_WIDTH = CELL * 10;
const MIN_HEIGHT = CELL * 5;

/**
 * The lyrics' size as a percentage on a glass pill centred over them, while a
 * pinch is held (docs/spec.md, "Lyrics size"). It shows as the pinch starts
 * and fades [MOTION_MS.lyricsSizeHold] after the fingers leave; under reduce
 * motion it goes without a fade. A pinch that starts again before then keeps
 * it. Only this pill re-renders as the percentage changes, never the lyrics.
 * Hidden, it's laid out as `display: none`, so its glass records nothing.
 * Screen readers don't read the pill: they hear the size once as the fingers
 * leave, when it changed.
 */
export function LyricsSizePill({ state }: { state: SharedValue<LyricsSizePillState | null> }) {
  const { strings } = useLocalisation();
  const reduceMotion = useReducedMotion();
  const [shown, setShown] = useState<LyricsSizePillState | null>(null);
  const [visible, setVisible] = useState(false);
  const [height, setHeight] = useState(MIN_HEIGHT);
  const opacity = useSharedValue(0);

  // A pinch's change, from the UI thread: the pill shows while the fingers are down.
  const receive = useCallback((now: LyricsSizePillState) => {
    setShown(now);
    if (now.holding) setVisible(true);
  }, []);

  useAnimatedReaction(
    () => state.get(),
    (now, before) => {
      if (now !== null && now !== before) scheduleOnRN(receive, now);
    },
  );

  const hide = useCallback(() => setVisible(false), []);

  useEffect(() => {
    if (shown === null) return;
    if (shown.holding) {
      opacity.set(reduceMotion ? 1 : withTiming(1, { duration: MOTION_MS.tap }));
      return;
    }
    if (shown.percent !== shown.from) {
      AccessibilityInfo.announceForAccessibility(
        strings.playbackText.lyricsSizeAnnouncement(shown.percent),
      );
    }
    const fade = reduceMotion ? 0 : MOTION_MS.starFade;
    opacity.set(
      withDelay(
        MOTION_MS.lyricsSizeHold,
        withTiming(0, { duration: fade }, (finished) => {
          "worklet";
          if (finished === true) scheduleOnRN(hide);
        }),
      ),
    );
  }, [shown, reduceMotion, opacity, hide, strings]);

  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  const radius = height / 2;

  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        StyleSheet.absoluteFill,
        { alignItems: "center", justifyContent: "center", display: visible ? "flex" : "none" },
      ]}
    >
      <Animated.View
        onLayout={({ nativeEvent: { layout } }) => setHeight(layout.height)}
        style={[
          {
            minWidth: MIN_WIDTH,
            minHeight: MIN_HEIGHT,
            paddingHorizontal: CELL * 2,
            borderRadius: radius,
            overflow: "hidden",
            alignItems: "center",
            justifyContent: "center",
          },
          style,
        ]}
      >
        <Glass backdropId={BACKDROP.lyrics} cornerRadius={radius} />
        <Text variant="body" weight={600} tabular>
          {strings.playbackText.lyricsSizePercent(shown?.percent ?? 100)}
        </Text>
      </Animated.View>
    </View>
  );
}
