import { makeMutable } from "react-native-reanimated";

/**
 * When a finger last lifted, moved off its place or had its touch taken, on the UI thread's clock
 * (a touch's own, `performance.now`). Kept there by `FingerWatch`: JS hears a lift late while it
 * mounts the page the tap opened.
 */
export const fingerLeftAt = makeMutable(0);

/** Whether the finger that went down at [touchAt] is still where it landed, as the UI thread knows it. */
export const fingerStays = (touchAt: number): boolean => {
  "worklet";
  return fingerLeftAt.get() < touchAt;
};
