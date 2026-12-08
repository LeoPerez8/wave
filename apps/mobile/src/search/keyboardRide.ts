import { useEffect } from "react";
import {
  KeyboardState,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  type AnimatedStyle,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import type { ViewStyle } from "react-native";

import { followSearchKeyboard, type KeyboardPhase } from "@/chrome/searchKeyboard";
import { useKeyboardFrame } from "@/overlay/keyboardFrame";

import { ridesKeyboard } from "./keyboardRideStep";
import { searchFieldFocus } from "./searchBarField";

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
 * when it closes. Only the keyboard the field raised is ridden
 * (`ridesKeyboard`); another field's leaves them, and the mini player, where
 * they were. The keyboard's height counts the navigation bar, which
 * [bottomInset] already lifts the row over (with the selection bar under it,
 * while a list on Search selects). The JS side hears only its
 * changes of phase and the height it settles at (`searchKeyboard`), so the
 * mini player steps aside and Search's lists pad for it.
 */
export function useKeyboardRide(bottomInset: number): AnimatedStyle<ViewStyle> {
  const { height, state } = useKeyboardFrame();
  const focused = useSharedValue(searchFieldFocus.get());
  const riding = useSharedValue(false);
  useEffect(() => searchFieldFocus.subscribe(() => focused.set(searchFieldFocus.get())), [focused]);
  useAnimatedReaction(
    () => {
      const phase = phaseOf(state.get());
      // Only an open keyboard's height is news; on the way up or down it changes every frame.
      return { phase, focused: focused.get(), height: phase === "open" ? height.get() : 0 };
    },
    (now, before) => {
      if (
        before !== null &&
        now.phase === before.phase &&
        now.focused === before.focused &&
        now.height === before.height
      )
        return;
      const was = riding.get();
      const rides = ridesKeyboard(now.phase, now.focused, was);
      if (rides !== was) riding.set(rides);
      // A keyboard not ridden is, to the JS side, no keyboard on Search.
      if (rides) scheduleOnRN(followSearchKeyboard, now.phase, now.height);
      else if (was) scheduleOnRN(followSearchKeyboard, "closed", 0);
    },
  );
  // Leaving Search takes the field, and what the JS side heard of the keyboard, with it.
  useEffect(() => () => followSearchKeyboard("closed", 0), []);
  return useAnimatedStyle(() => ({
    transform: [{ translateY: riding.get() ? -Math.max(0, height.get() - bottomInset) : 0 }],
  }));
}
