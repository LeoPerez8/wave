import { MOTION_MS } from "@wave/core";
import { useLayoutEffect } from "react";
import {
  createAnimatedComponent,
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path, type PathProps } from "react-native-svg";

import { motionDuration, timingConfig } from "@/motion/motionDuration";

import { playPausePath } from "./playerMotion";

const AnimatedPath = createAnimatedComponent(Path);

/** A two-piece play/pause glyph that can reverse cleanly if playback changes mid-transition. */
export function PlayPauseGlyph({
  playing,
  size,
  color,
}: {
  playing: boolean;
  size: number;
  color: string;
}) {
  const progress = useSharedValue(playing ? 1 : 0);
  const reduceMotion = useReducedMotion();
  useLayoutEffect(() => {
    progress.set(
      reduceMotion
        ? Number(playing)
        : withTiming(Number(playing), {
            ...timingConfig(motionDuration(MOTION_MS.playerControl)),
            easing: Easing.out(Easing.cubic),
          }),
    );
  }, [playing, progress, reduceMotion]);
  const animatedProps = useAnimatedProps<PathProps>(() => ({ d: playPausePath(progress.get()) }));
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessible={false}>
      <AnimatedPath animatedProps={animatedProps} fill={color} />
    </Svg>
  );
}
