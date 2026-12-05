import { PREFETCH_ON_REST, restingStill, type TouchPoint } from "@wave/core";
import { useEffect, useRef, useState } from "react";
import type { GestureResponderEvent } from "react-native";

/**
 * What a press does with the finger resting on it: [onIntent] is called once the finger has
 * stayed within the touch slop for Core's `PREFETCH_ON_REST.restMs` from touch start (a scroll's
 * finger leaves it sooner), and may return what undoes it, called if a scroll then takes the
 * touch (#1603). A lift keeps what it did: the tap's own handler follows. A long press that engages
 * ([held]) sets it aside to undo once its menu has entered ([release]), so nothing changes the
 * screens while that menu opens (#1675).
 */
export type RestIntent = () => (() => void) | void;

const pointOf = ({ nativeEvent }: GestureResponderEvent): TouchPoint | undefined =>
  Number.isFinite(nativeEvent.pageX) && Number.isFinite(nativeEvent.pageY)
    ? { x: nativeEvent.pageX, y: nativeEvent.pageY }
    : undefined;

/** `Press`'s hold on [onIntent]: its touch handlers call these. Without one, each does nothing. */
export const useRestIntent = (onIntent: RestIntent | undefined) => {
  const latest = useRef(onIntent);
  useEffect(() => {
    latest.current = onIntent;
  });
  const [hold] = useState(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let down: TouchPoint | undefined;
    let undo: (() => void) | null = null;
    // What a long press set aside, undone once its menu entered (or the press goes).
    let afterHold: (() => void) | null = null;
    const endHold = () => {
      const pending = afterHold;
      afterHold = null;
      pending?.();
    };
    const stop = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    return {
      touchStart: (event: GestureResponderEvent): void => {
        stop();
        endHold();
        undo = null;
        if (latest.current === undefined) return;
        down = pointOf(event);
        timer = setTimeout(() => {
          timer = undefined;
          undo = latest.current?.() ?? null;
        }, PREFETCH_ON_REST.restMs);
      },
      touchMove: (event: GestureResponderEvent): void => {
        if (timer === undefined || down === undefined) return;
        const point = pointOf(event);
        if (point !== undefined && !restingStill(down, point)) stop();
      },
      /** The finger lifted: what the rest did stays for the tap (a hold's waits for its menu). */
      lifted: (): void => {
        stop();
        undo = null;
      },
      /** A long press engaged: what the rest did is undone at [release], not before its menu. */
      held: (): void => {
        stop();
        if (undo !== null) afterHold = undo;
        undo = null;
      },
      /** A scroll took the touch (or it was cancelled): what the rest did is undone. */
      taken: (): void => {
        stop();
        const pending = undo;
        undo = null;
        pending?.();
        endHold();
      },
      /** The held press's menu entered, or it opened none: what the rest did is undone now. */
      release: endHold,
      stop,
      /** The press went away: a hold's undo still runs. */
      gone: (): void => {
        stop();
        endHold();
      },
    };
  });
  useEffect(() => hold.gone, [hold]);
  return hold;
};
