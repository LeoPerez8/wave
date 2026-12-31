import { MOTION_MS } from "@wave/core";
import { useLayoutEffect, useRef, useState } from "react";
import { useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { afterPaint } from "@/lib/afterPaint";

import { motionDuration, timingConfig } from "./motionDuration";

/**
 * A list as it takes another order: the rows in sight fade out in the old one, the list takes the
 * new one while none shows, and those now in sight fade in. One value for them all, so thousands of
 * songs cost what a screenful does, and what the list reads of the whole order is read while
 * nothing on it can be seen to stop (#3358). [orders] counts the reorders; any other change of
 * [rows] shows at once, and so does this one unless the list [moves].
 */
export function useOrderFade<Rows>(rows: Rows, orders: number, moves: boolean) {
  const opacity = useSharedValue(1);
  const [shown, setShown] = useState({ rows, orders });
  /** The reorder whose old rows have gone. */
  const [gone, setGone] = useState(orders);
  const leaving = moves && shown.orders !== orders && gone !== orders;
  if (!leaving && (shown.rows !== rows || shown.orders !== orders)) setShown({ rows, orders });
  const fades = useRef(0);
  useLayoutEffect(() => {
    if (!leaving) return;
    const fade = ++fades.current;
    const left = () => {
      if (fade === fades.current) setGone(orders);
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
  }, [leaving, orders, opacity]);
  return { ...(leaving ? shown : { rows, orders }), opacity };
}
