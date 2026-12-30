import * as Haptics from "expo-haptics";
import { useCallback, useState } from "react";
import { usePanGesture } from "react-native-gesture-handler";
import { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { MOTION_MS } from "@wave/core";
import { handleHold } from "@/motion/handleHold";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { useLongPressDelayMs } from "@/settings/longPressDelay";

// React Bits' Tear Ticket: how far the paper leans, and the spring it leans by.
const MOST = 9;
/** Its perspective, to the ticket's width. */
const DEPTH = 1000 / 460;
/** What a press sinks the ticket by. */
const SINK = 0.02;
const SPRING = { stiffness: 220, damping: 24, mass: 0.6 };
/** How far the portrait slides behind its frame at the full lean. */
const PARALLAX = 6;
/** The ink floats the other way, a little above the paper. */
const INK = -0.22;

const lean = (at: number, size: number) => {
  "worklet";
  return Math.min(1, Math.max(-1, (at / size) * 2 - 1));
};

/** While a finger holds the ticket, it leans towards wherever the finger goes. */
export function useTicketTilt({ enabled, width }: { enabled: boolean; width: number }) {
  const reduced = useReducedMotion();
  const delay = useLongPressDelayMs();
  const [held, setHeld] = useState(false);
  const height = useSharedValue(0);
  // Each from -1 to 1: where the finger is, from the middle of the ticket.
  const across = useSharedValue(0);
  const down = useSharedValue(0);
  const lift = useSharedValue(0);
  // The ticket sinks here, not in Press, whose dimming would show the tickets behind through it.
  const sunk = useSharedValue(0);
  const press = useCallback(
    (down: boolean) =>
      sunk.set(withTiming(down ? 1 : 0, timingConfig(motionDuration(MOTION_MS.tap)))),
    [sunk],
  );
  const hold = useCallback((held: boolean) => {
    if (held) void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setHeld(held);
  }, []);
  const follow = (x: number, y: number) => {
    "worklet";
    if (reduced || !height.get()) return;
    across.set(withSpring(lean(x, width), SPRING));
    down.set(withSpring(lean(y, height.get()), SPRING));
  };
  const gesture = usePanGesture({
    enabled,
    activateAfterLongPress: delay,
    minDistance: handleHold.minDistance,
    onActivate: (event) => {
      "worklet";
      scheduleOnRN(hold, true);
      sunk.set(withTiming(0, timingConfig(MOTION_MS.tap)));
      if (!reduced) lift.set(withSpring(1, SPRING));
      follow(event.x, event.y);
    },
    onUpdate: (event) => {
      "worklet";
      follow(event.x, event.y);
    },
    onDeactivate: () => {
      "worklet";
      scheduleOnRN(hold, false);
      across.set(withSpring(0, SPRING));
      down.set(withSpring(0, SPRING));
      lift.set(withSpring(0, SPRING));
    },
  });
  const plane = useAnimatedStyle(() => ({
    transform: [
      { perspective: width * DEPTH },
      { rotateX: `${-down.get() * MOST}deg` },
      { rotateY: `${across.get() * MOST}deg` },
      { scale: 1 - sunk.get() * SINK },
    ],
  }));
  const portrait = useAnimatedStyle(() => ({
    transform: [
      { translateX: -across.get() * PARALLAX },
      { translateY: -down.get() * PARALLAX },
      // Room to slide without showing the frame's edges.
      { scale: 1 + lift.get() * 0.08 },
    ],
  }));
  const ink = useAnimatedStyle(() => ({
    transform: [
      { translateX: -across.get() * PARALLAX * INK },
      { translateY: -down.get() * PARALLAX * INK },
    ],
  }));
  return { gesture, held, press, height, plane, portrait, ink };
}
