import { MOTION_MS } from "@wave/core";
import { useLayoutEffect } from "react";
import {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { chrome } from "./chrome";

/** Ease-out exponential, the app's ease: fast to answer, quiet to settle. */
const CHANGE = { duration: MOTION_MS.tap, easing: Easing.out(Easing.exp) };

/**
 * The tab bar's change of shape on Search (#1947): the Search pill grows leftwards into the field
 * while the tabs pill shrinks into the round pill, over the fixed 140 ms with the app's ease, and
 * back when Search is left; under Remove animations it changes at once. Each pill starts from the
 * round pill's width and shares the rest of the row with the other by its growth, so the row stays
 * full through the change. It runs on the UI thread over the screen already shown: the tab switch
 * never waits for it. [search] is the shape the bar is taking.
 */
export function useSearchShape(search: boolean) {
  const reduceMotion = useReducedMotion();
  const target = search ? 1 : 0;
  // 0 is the tabs' shape, 1 Search's.
  const shape = useSharedValue(target);
  useLayoutEffect(() => {
    if (shape.get() === target) return;
    shape.set(reduceMotion ? target : withTiming(target, CHANGE));
  }, [shape, target, reduceMotion]);
  const tabs = useAnimatedStyle(() => ({
    flexBasis: chrome.tabBar,
    flexGrow: 1 - shape.get(),
    flexShrink: 0,
  }));
  const searchPill = useAnimatedStyle(() => ({
    flexBasis: chrome.tabBar,
    flexGrow: shape.get(),
    flexShrink: 0,
  }));
  return { tabs, search: searchPill };
}
