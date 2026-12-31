import { MOTION_MS } from "@wave/core";
import { useLayoutEffect, useRef, useState } from "react";
import { useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { afterPaint } from "@/lib/afterPaint";
import { motionDuration, timingConfig } from "@/motion/motionDuration";

/**
 * Up Next as it is reshuffled: the rows in sight fade out in the old order, the list takes the new
 * one while none shows, and those now in sight fade in. One value for them all, so thousands of
 * songs cost what a screenful does, and what the list reads of the whole queue is read while
 * nothing on it can be seen to stop (#3358). [reshuffles] counts the reorders; any other change of
 * [queue] shows at once, and so does this one unless the list [moves].
 */
export function useReshuffleFade<Q>(queue: Q, reshuffles: number, moves: boolean) {
  const opacity = useSharedValue(1);
  const [shown, setShown] = useState({ queue, reshuffles });
  /** The reorder whose old rows have gone. */
  const [gone, setGone] = useState(reshuffles);
  const leaving = moves && shown.reshuffles !== reshuffles && gone !== reshuffles;
  if (!leaving && (shown.queue !== queue || shown.reshuffles !== reshuffles))
    setShown({ queue, reshuffles });
  const fades = useRef(0);
  useLayoutEffect(() => {
    if (!leaving) return;
    const fade = ++fades.current;
    const left = () => {
      if (fade === fades.current) setGone(reshuffles);
    };
    opacity.set(
      withTiming(0, timingConfig(motionDuration(MOTION_MS.skipOut)), () => {
        "worklet";
        scheduleOnRN(left);
      }),
    );
    const comeIn = () => {
      if (fade === fades.current)
        opacity.set(withTiming(1, timingConfig(motionDuration(MOTION_MS.tabSwitch))));
    };
    // The new rows' views come with a later frame than this value would.
    return () => void afterPaint().then(comeIn);
  }, [leaving, reshuffles, opacity]);
  return { ...(leaving ? shown : { queue, reshuffles }), opacity };
}
