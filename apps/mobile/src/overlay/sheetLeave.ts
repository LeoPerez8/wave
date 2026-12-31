import type { SharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

/** The most of the way out one frame may take, in ms. */
const STEP_MS = 20;

/**
 * Takes [progress] back to 0 from the UI thread, then tells JS [gone]; [run] turning from [mine]
 * calls it off. A menu's entry changes the screen under it as the sheet leaves, which can hold the
 * UI thread up: time it lost isn't counted, or the sheet would vanish in the next frame (#3358).
 */
export const leaveOnUi = (
  progress: SharedValue<number>,
  run: SharedValue<number>,
  mine: number,
  ms: number,
  gone: () => void,
): void => {
  "worklet";
  const from = progress.get();
  if (from === 0 || ms === 0) {
    progress.set(0);
    scheduleOnRN(gone);
    return;
  }
  let spent = 0;
  let last: number | undefined;
  const step = (at: number): void => {
    if (run.get() !== mine) return;
    if (last !== undefined) spent += Math.min(Math.max(0, at - last), STEP_MS);
    last = at;
    const left = Math.max(0, 1 - spent / ms);
    progress.set(from * left * left * left);
    if (left === 0) scheduleOnRN(gone);
    else requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
};
