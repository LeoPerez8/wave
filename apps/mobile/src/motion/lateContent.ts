import { MOTION_MS } from "@wave/core";
import { useEffect, useMemo, useState } from "react";
import { Easing, useSharedValue, type SharedValue } from "react-native-reanimated";

import { onceMounted, onFlightClock } from "./flightClock";
import { motionDuration } from "./motionDuration";

/** What a row, a button or a line that comes late wears. */
export type Arrival = { readonly opacity: SharedValue<number> };

/**
 * What a page opened without, all of it on one clock: unseen in its place until [ready] and drawn,
 * then in as one fade. Undefined when the page had it in its first frame.
 */
export function useLateContent(ready: boolean): Arrival | undefined {
  const [late] = useState(!ready);
  const opacity = useSharedValue(late ? 0 : 1);
  useEffect(() => {
    if (!late || !ready) return;
    // The rows mount in the frames after this: a clock started now would run out on an empty page.
    onceMounted(() =>
      opacity.set(onFlightClock(1, motionDuration(MOTION_MS.tabSwitch), Easing.out(Easing.quad))),
    );
  }, [late, ready, opacity]);
  return useMemo(() => (late ? { opacity } : undefined), [late, opacity]);
}
