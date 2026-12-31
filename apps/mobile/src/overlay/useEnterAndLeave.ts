import { MOTION_MS } from "@wave/core";
import { useLayoutEffect } from "react";
import { useSharedValue, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { easeOutExpo } from "@/motion/easeOutExpo";
import { motionDuration } from "@/motion/motionDuration";

import { leaveOnUi } from "./sheetLeave";

/** Tells each sheet's way out apart. */
let nextLeave = 0;

/**
 * How far something floating at the root (a card, the toast) has come in,
 * from 0 to 1, over 140 ms (at once under reduce motion). It comes in
 * once [ready] (measured, so it appears where it settles) and goes back to 0
 * when [leaving], then `remove(id)` takes it off. A layout effect, so the
 * entrance starts with the frame it is first drawn in.
 */
export const useEnterAndLeave = ({
  id,
  ready,
  leaving,
  remove,
  entered,
  duration = MOTION_MS.tap,
  sheet = false,
}: {
  /** It leaves by sliding out, a step a frame (`leaveOnUi`), rather than fading. */
  readonly sheet?: boolean | undefined;
  readonly duration?: number | undefined;
  readonly id: number;
  readonly ready: boolean;
  readonly leaving: boolean;
  /** Module-level, so it never changes. */
  readonly remove: (id: number) => void;
  /** Stable, like [remove]: called once the entrance finished (a long-press menu's timing, #1555). */
  readonly entered?: (() => void) | undefined;
}): SharedValue<number> => {
  const progress = useSharedValue(0);
  const run = useSharedValue(0);
  useLayoutEffect(() => {
    if (!ready) return undefined;
    const target = leaving ? 0 : 1;
    const gone = () => remove(id);
    if (sheet && leaving) {
      const mine = ++nextLeave;
      run.set(mine);
      scheduleOnUI(leaveOnUi, progress, run, mine, motionDuration(duration), gone);
      return () => run.set(0);
    }
    progress.set(
      withTiming(target, { duration, easing: easeOutExpo }, (finished) => {
        if (finished && target === 0) scheduleOnRN(gone);
        if (finished && target === 1 && entered !== undefined) scheduleOnRN(entered);
      }),
    );
    return undefined;
  }, [id, ready, leaving, remove, entered, progress, duration, sheet, run]);
  return progress;
};
