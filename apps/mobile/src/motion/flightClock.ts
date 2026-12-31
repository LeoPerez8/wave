import {
  defineAnimation,
  type AnimationCallback,
  type EasingFunction,
} from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

/** The most a flight moves on in one frame: two of a 60 Hz screen's. */
const STEP_MS = 34;

interface Going {
  toValue: number;
  current: number;
  startValue: number;
  spent: number;
  at: number;
}

/**
 * `withTiming` for a flight and what goes with it, on a clock that waits for the screen. Mounting a
 * page can hold the UI thread for hundreds of milliseconds: a timing counts them and jumps ahead in
 * the next frame, this one goes on from where the last frame left it.
 */
export const onFlightClock = <T>(
  to: T,
  ms: number,
  easing: EasingFunction,
  done?: AnimationCallback,
): T => {
  "worklet";
  return defineAnimation(to as never, () => {
    "worklet";
    return {
      onStart: (going: Going, value: number, now: number) => {
        "worklet";
        going.startValue = value;
        going.current = value;
        going.spent = 0;
        going.at = now;
      },
      onFrame: (going: Going, now: number) => {
        "worklet";
        going.spent += Math.min(STEP_MS, Math.max(0, now - going.at));
        going.at = now;
        const over = going.spent >= ms;
        going.current = over
          ? going.toValue
          : going.startValue + (going.toValue - going.startValue) * easing(going.spent / ms);
        return over;
      },
      toValue: to,
      current: to,
      callback: done,
      // A flight never starts with motion off.
      reduceMotion: false,
    } as never;
  });
};

const inTwoFrames = (run: () => void): void => {
  "worklet";
  requestAnimationFrame(() => requestAnimationFrame(() => scheduleOnRN(run)));
};

/**
 * Runs [run] once the commit under way is on screen. A first page can take the UI thread hundreds of
 * milliseconds to mount, and until then nothing on it, or in flight to it, can load or say so.
 */
export const onceMounted = (run: () => void): void => scheduleOnUI(inTwoFrames, run);
