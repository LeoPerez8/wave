import { useLayoutEffect, type RefObject } from "react";
import type { ScrollViewInstance } from "react-native";

/** Puts [scroll] back at its start once Related is out of use, so every open begins there (#3495). */
export const useBackToStart = (
  scroll: RefObject<ScrollViewInstance | null>,
  inUse: boolean,
): void => {
  useLayoutEffect(() => {
    if (!inUse) scroll.current?.scrollTo({ x: 0, y: 0, animated: false });
  }, [scroll, inUse]);
};
