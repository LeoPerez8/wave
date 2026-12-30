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

import { playPausePaths } from "./playerMotion";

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
  const left = useAnimatedProps<PathProps>(() => ({
    d: playPausePaths(progress.get())[0],
  }));
  const right = useAnimatedProps<PathProps>(() => ({
    d: playPausePaths(progress.get())[1],
  }));
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessible={false}>
      <AnimatedPath animatedProps={left} fill={color} />
      <AnimatedPath animatedProps={right} fill={color} />
    </Svg>
  );
}
