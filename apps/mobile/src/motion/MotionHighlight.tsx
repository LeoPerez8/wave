import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useState } from "react";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withTiming,
} from "react-native-reanimated";

import { motionDuration, timingConfig, useReducedMotion } from "./motionDuration";

const WASH = { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 } as const;
/** How strong the wash gets, over which the row's text still reads. */
const PEAK = 0.18;

/**
 * Points out what it lies over once: a wash of the accent comes up and fades away each time [run]
 * changes for the same [owner]. Put it first in the row it marks. It draws nothing at rest, on the
 * first draw, or with Remove animations on.
 */
export function MotionHighlight({
  run,
  owner,
  radius,
}: {
  run: string | number | undefined;
  owner?: string | number | undefined;
  radius?: number;
}) {
  const reduced = useReducedMotion();
  const [state, setState] = useState({ owner, run, lit: false });
  if (state.owner !== owner) setState({ owner, run, lit: false });
  else if (state.run !== run) setState({ owner, run, lit: run !== undefined });
  const land = useCallback(() => setState((now) => ({ ...now, lit: false })), []);
  if (!state.lit || reduced) return null;
  return <Wash key={String(run)} radius={radius} land={land} />;
}

function Wash({ radius, land }: { radius: number | undefined; land: () => void }) {
  const opacity = useSharedValue(0);
  useLayoutEffect(() => {
    const up = motionDuration(MOTION_MS.tabSwitch);
    const away = motionDuration(MOTION_MS.artworkCrossfade);
    opacity.set(
      withSequence(withTiming(PEAK, timingConfig(up)), withTiming(0, timingConfig(away))),
    );
    const timer = setTimeout(land, up + away);
    return () => clearTimeout(timer);
  }, [opacity, land]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return (
    <Animated.View
      pointerEvents="none"
      className="bg-accent"
      style={[WASH, { borderRadius: radius }, style]}
    />
  );
}
