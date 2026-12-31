import {
  HOLD_SKIP_MARKS,
  HOLD_SKIP_STEP_MS,
  holdSkipRing,
  MOTION_MS,
  type HoldSkipDirection,
} from "@wave/core";
import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { CELL } from "@/catalog/grid";
import { motionDuration, useReducedMotion } from "@/motion/motionDuration";

/** From the button's middle to the marks, clear of its icon and past a fingertip's middle. */
const RADIUS_OF_RING = CELL * 4.5;
/** The trail behind the last mark: its pieces, and the turn between two of them. */
const TRAIL = 14;
const TRAIL_STEP = 4;

const at = (degrees: number) =>
  [{ rotate: `${degrees}deg` }, { translateY: -RADIUS_OF_RING }] as const;

const MARKS = Array.from({ length: HOLD_SKIP_MARKS }, (_, mark) => mark + 1);
const PIECES = Array.from({ length: TRAIL }, (_, piece) => piece);

/**
 * The ring round a held Next or Previous: each jump lights a mark, and a trail runs to it. A full
 * turn is one minute, and Previous turns the other way.
 */
export function SkipComet({
  direction,
  movedMs,
}: {
  direction: HoldSkipDirection;
  movedMs: number;
}) {
  const reduced = useReducedMotion();
  const { turns, lit } = holdSkipRing(movedMs);
  const turned = useSharedValue(0);
  const glow = useSharedValue(0);
  const first = Math.abs(movedMs) <= HOLD_SKIP_STEP_MS;
  useEffect(() => {
    if (reduced) return;
    const duration = motionDuration(MOTION_MS.skipComet);
    // A new hold starts from the top again.
    if (first) turned.set(0);
    turned.set(withTiming(turns, { duration, easing: Easing.out(Easing.cubic) }));
    glow.set(withSequence(withTiming(1, { duration: duration / 4 }), withTiming(0, { duration })));
  }, [turns, first, reduced, turned, glow]);
  const trail = useAnimatedStyle(() => ({
    opacity: glow.get(),
    transform: [{ rotate: `${turned.get() * 360}deg` }],
  }));
  const last = (Math.ceil(turns * HOLD_SKIP_MARKS) - 1) % HOLD_SKIP_MARKS;
  return (
    <View
      style={[
        StyleSheet.absoluteFill,
        styles.middle,
        direction === "back" && { transform: [{ scaleX: -1 }] },
      ]}
    >
      {reduced ? null : (
        <Animated.View style={[StyleSheet.absoluteFill, styles.middle, trail]}>
          {PIECES.map((piece) => (
            <View
              key={piece}
              className="bg-foreground"
              style={[
                styles.piece,
                { opacity: 0.7 * (1 - piece / TRAIL), transform: at(-piece * TRAIL_STEP) },
              ]}
            />
          ))}
        </Animated.View>
      )}
      {MARKS.map((mark) => (
        <View
          key={mark}
          testID="skip-mark"
          className="bg-foreground"
          style={[
            styles.mark,
            {
              opacity: mark - 1 === last ? 1 : mark <= lit ? 0.7 : 0.2,
              transform: at((mark * 360) / HOLD_SKIP_MARKS),
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  middle: { alignItems: "center", justifyContent: "center" },
  piece: { position: "absolute", width: CELL / 2, height: CELL / 4 },
  mark: { position: "absolute", width: CELL / 4, height: (CELL * 3) / 4 },
});
