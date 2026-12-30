import { MOTION_MS } from "@wave/core";
import { useEffect } from "react";
import {
  createAnimatedComponent,
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Polygon, type PolygonProps } from "react-native-svg";

import { motionDuration, timingConfig } from "@/motion/motionDuration";

import { playPausePolygons } from "./playerMotion";

const AnimatedPolygon = createAnimatedComponent(Polygon);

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
  useEffect(() => {
    progress.set(
      reduceMotion
        ? Number(playing)
        : withTiming(Number(playing), {
            ...timingConfig(motionDuration(MOTION_MS.playerControl)),
            easing: Easing.out(Easing.cubic),
          }),
    );
  }, [playing, progress, reduceMotion]);
  const left = useAnimatedProps<PolygonProps>(() => ({
    points: playPausePolygons(progress.get())[0],
  }));
  const right = useAnimatedProps<PolygonProps>(() => ({
    points: playPausePolygons(progress.get())[1],
  }));
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessible={false}>
      <AnimatedPolygon animatedProps={left} fill={color} />
      <AnimatedPolygon animatedProps={right} fill={color} />
    </Svg>
  );
}
