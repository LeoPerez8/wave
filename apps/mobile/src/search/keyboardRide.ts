import { useEffect } from "react";
import {
  KeyboardState,
  useAnimatedReaction,
  useAnimatedStyle,
  type AnimatedStyle,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { ViewStyle } from "react-native";

import { followSearchKeyboard, type KeyboardPhase } from "@/chrome/searchKeyboard";
import { useKeyboardFrame } from "@/overlay/keyboardFrame";

const phaseOf = (state: KeyboardState): KeyboardPhase => {
  "worklet";
  if (state === KeyboardState.OPENING) return "opening";
  if (state === KeyboardState.OPEN) return "open";
  if (state === KeyboardState.CLOSING) return "closing";
  return "closed";
};

/**
 * Search's field and filter pills riding the keyboard (#1946): a style that
 * lifts them over it frame by frame on the UI thread, back to the bar's row
 * when it closes. The keyboard's height counts the navigation bar, which
 * [bottomInset] already lifts the row over (with the selection bar under it,
 * while a list on Search selects). The JS side hears only its
 * changes of phase and the height it settles at (`searchKeyboard`), so the
 * mini player steps aside and Search's lists pad for it.
 */
export function useKeyboardRide(bottomInset: number): AnimatedStyle<ViewStyle> {
  const { height, state } = useKeyboardFrame();
  useAnimatedReaction(
    () => {
      const phase = phaseOf(state.get());
      // Only an open keyboard's height is news; on the way up or down it changes every frame.
      return { phase, height: phase === "open" ? height.get() : 0 };
    },
    (now, before) => {
      if (before !== null && now.phase === before.phase && now.height === before.height) return;
      scheduleOnRN(followSearchKeyboard, now.phase, now.height);
    },
  );
  // Leaving Search takes the field, and what the JS side heard of the keyboard, with it.
  useEffect(() => () => followSearchKeyboard("closed", 0), []);
  return useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.max(0, height.get() - bottomInset) }],
  }));
}
