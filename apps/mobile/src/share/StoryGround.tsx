import { Canvas, LinearGradient, Rect, vec } from "@shopify/react-native-skia";
import { MOTION_MS, type LyricStoryBackground } from "@wave/core";
import { useLayoutEffect, useRef } from "react";
import { StyleSheet } from "react-native";
import {
  interpolateColor,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";

/**
 * A Story's ground: [story]'s colours top to bottom, as Instagram draws them. New colours fade in
 * from the ones on screen, a change half way included.
 */
export function StoryGround({
  story: { top, bottom },
  width,
  height,
}: {
  story: LyricStoryBackground;
  width: number;
  height: number;
}) {
  const reduced = useReducedMotion();
  const colours = useSharedValue({ from: [top, bottom], to: [top, bottom] });
  const at = useSharedValue(1);
  const shown = useRef(`${top}${bottom}`);
  const drawn = useDerivedValue(() => {
    const { from, to } = colours.get();
    return from.map((colour, index) => interpolateColor(at.get(), [0, 1], [colour, to[index]!]));
  });
  useLayoutEffect(() => {
    if (shown.current === `${top}${bottom}`) return;
    shown.current = `${top}${bottom}`;
    colours.set((last) => {
      "worklet";
      const now = last.from.map((colour, index) =>
        interpolateColor(at.get(), [0, 1], [colour, last.to[index]!]),
      );
      return { from: now, to: [top, bottom] };
    });
    at.set(0);
    at.set(reduced ? 1 : withTiming(1, timingConfig(motionDuration(MOTION_MS.tileCrossfade))));
  }, [top, bottom, reduced, colours, at]);
  return (
    <Canvas style={StyleSheet.absoluteFill}>
      <Rect x={0} y={0} width={width} height={height}>
        <LinearGradient start={vec(0, 0)} end={vec(0, height)} colors={drawn} />
      </Rect>
    </Canvas>
  );
}
