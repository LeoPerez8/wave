import { PREFETCH_ON_REST, restingStill, type TouchPoint } from "@wave/core";
import { useEffect, useRef, useState } from "react";
import type { GestureResponderEvent } from "react-native";

/**
 * What a press does with the finger resting on it: [onIntent] is called once the finger has
 * stayed within the touch slop for Core's `PREFETCH_ON_REST.restMs` from touch start (a scroll's
 * finger leaves it sooner), and may return what undoes it, called if a scroll then takes the
 * touch (#1603). A lift keeps what it did: the tap's own handler follows.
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
    const stop = () => {
      clearTimeout(timer);
      timer = undefined;
    };
    return {
      touchStart: (event: GestureResponderEvent): void => {
        stop();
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
      /** The finger lifted: what the rest did stays for the tap. */
      lifted: (): void => {
        stop();
        undo = null;
      },
      /** A scroll took the touch (or it was cancelled): what the rest did is undone. */
      taken: (): void => {
        stop();
        const pending = undo;
        undo = null;
        pending?.();
      },
      stop,
    };
  });
  useEffect(() => hold.stop, [hold]);
  return hold;
};
