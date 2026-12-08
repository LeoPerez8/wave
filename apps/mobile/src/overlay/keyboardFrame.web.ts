import { useEffect } from "react";
import { KeyboardState, useSharedValue, type AnimatedKeyboardInfo } from "react-native-reanimated";

import { useKeyboardHeight } from "./keyboard";

/**
 * The canvas has no keyboard: its frame is the one a scenario simulates
 * (`setCanvasKeyboardHeight`), there at once, never travelling.
 */
export const useKeyboardFrame = (): AnimatedKeyboardInfo => {
  const now = useKeyboardHeight();
  const height = useSharedValue(now);
  const state = useSharedValue(now > 0 ? KeyboardState.OPEN : KeyboardState.CLOSED);
  useEffect(() => {
    height.set(now);
    state.set(now > 0 ? KeyboardState.OPEN : KeyboardState.CLOSED);
  }, [now, height, state]);
  return { height, state };
};
