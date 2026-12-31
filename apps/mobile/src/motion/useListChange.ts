import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useRef } from "react";
import {
  useSharedValue,
  type EntryAnimationsValues,
  type ExitAnimationsValues,
  type LayoutAnimationFunction,
} from "react-native-reanimated";

import { motionDuration, useReducedMotion } from "./motionDuration";
import { enterContent, leaveContent } from "./MotionSlot";
import { rowTransition } from "./rowTransition";

/**
 * How the rows of a short list (a `FlatList`) move as what it holds changes: those that stay slide,
 * the rest fade. Only for a moment after [shown] changes, so a row that scrolling mounts is simply
 * there.
 */
export function useListChange(shown: unknown) {
  const reduced = useReducedMotion();
  const last = useRef(shown);
  const until = useSharedValue(0);
  useLayoutEffect(() => {
    if (last.current === shown) return;
    last.current = shown;
    until.set(reduced ? 0 : Date.now() + motionDuration(MOTION_MS.skipIn));
  }, [reduced, shown, until]);
  const layout = useCallback<LayoutAnimationFunction>(
    (frame) => {
      "worklet";
      return Date.now() < until.get()
        ? rowTransition(frame)
        : { initialValues: {}, animations: {} };
    },
    [until],
  );
  const entering = useCallback(
    (frame: EntryAnimationsValues) => {
      "worklet";
      return Date.now() < until.get() ? enterContent(frame) : { initialValues: {}, animations: {} };
    },
    [until],
  );
  const exiting = useCallback(
    (frame: ExitAnimationsValues) => {
      "worklet";
      return Date.now() < until.get() ? leaveContent(frame) : { initialValues: {}, animations: {} };
    },
    [until],
  );
  return reduced ? {} : { layout, entering, exiting };
}
