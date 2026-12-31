import { MOTION_MS, type SpineLayout } from "@wave/core";
import { memo, useId, useLayoutEffect } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { Defs, LinearGradient, Rect, Stop, Svg } from "react-native-svg";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { useThemeColor } from "@/theme/useThemeColor";

import { ENTRY } from "@/motion/entry";
import { CELL, grid } from "./grid";
import { curvedPlace, curveReach, type SpineCurve } from "./spineCurve";
import { SPINE_PLACE_WIDTH, SpineWord } from "./SpineWord";

/** The spine's middle, from the right of its touch target. */
const MIDDLE = grid.spine / 2;

/**
 * The spine's words while a finger holds it: those near the chosen place grow and move off the edge
 * in a curve, all on the UI thread. Mounted only then, over the spine's own words, which hide in the
 * same commit.
 */
export function SpineCurveLayer({
  layout,
  labels,
  chosen,
  curve,
  characters,
  labelHeight,
  place,
  open,
  mounted,
  held,
  drop,
}: {
  layout: SpineLayout;
  /** Each place's word, null where the list has nothing. */
  labels: readonly (string | null)[];
  chosen: string | null;
  curve: SpineCurve;
  /** The longest word's length. */
  characters: number;
  labelHeight: number;
  /** The chosen place, gliding from one to the next. */
  place: SharedValue<number>;
  open: SharedValue<number>;
  /** Whether this layer is there, for the UI thread. */
  mounted: SharedValue<boolean>;
  /** The letter under the finger; null once it has lifted. */
  held: SharedValue<string | null>;
  /** Takes this layer away, unless a finger holds the spine again. */
  drop: () => void;
}) {
  // It opens only once it is there, so it never starts part of the way out, and only under a
  // finger: a quick tap has lifted by now, which only the UI thread knows for sure.
  useLayoutEffect(() => {
    const config = { ...timingConfig(motionDuration(MOTION_MS.tap)), easing: ENTRY.ease };
    scheduleOnUI(() => {
      "worklet";
      mounted.set(true);
      if (held.get() === null) scheduleOnRN(drop);
      else open.set(withTiming(1, config));
    });
    return () =>
      scheduleOnUI(() => {
        "worklet";
        mounted.set(false);
        open.set(0);
      });
  }, [open, mounted, held, drop]);
  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute bottom-0 right-0 top-0"
      style={{ width: grid.spine }}
    >
      <Veil width={curveReach(curve, characters, labelHeight) + CELL * 8} open={open} />
      {layout.slots.map((slot, index) => {
        const label = labels[index];
        return label == null ? null : (
          <CurvedWord
            key={slot.letter}
            label={label}
            active={slot.letter === chosen}
            drawn={slot.label}
            index={index}
            height={layout.slotHeight}
            curve={curve}
            place={place}
            open={open}
          />
        );
      })}
    </View>
  );
}

const CurvedWord = memo(function CurvedWord({
  label,
  active,
  drawn,
  index,
  height,
  curve,
  place,
  open,
}: {
  label: string;
  active: boolean;
  drawn: boolean;
  index: number;
  height: number;
  curve: SpineCurve;
  place: SharedValue<number>;
  open: SharedValue<number>;
}) {
  const style = useAnimatedStyle(() => {
    const { x, y, scale, opacity } = curvedPlace(
      (index - place.get()) * height,
      open.get(),
      drawn,
      curve,
    );
    return { opacity, transform: [{ translateX: x }, { translateY: y }, { scale }] };
  });
  return (
    <Animated.View
      className="absolute items-center justify-center"
      style={[
        {
          top: CELL + index * height,
          height,
          width: SPINE_PLACE_WIDTH,
          left: MIDDLE - SPINE_PLACE_WIDTH / 2,
        },
        style,
      ]}
    >
      <SpineWord active={active}>{label}</SpineWord>
    </Animated.View>
  );
});

/** Dims the rows' ends under the curve, so its words read over them. */
function Veil({ width, open }: { width: number; open: SharedValue<number> }) {
  const ground = useThemeColor("background");
  const id = `spine-veil-${useId().replace(/\W/g, "")}`;
  const style = useAnimatedStyle(() => ({ opacity: open.get() }));
  return (
    <Animated.View className="absolute bottom-0 right-0 top-0" style={[{ width }, style]}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset={0} stopColor={ground} stopOpacity={0} />
            <Stop offset={0.45} stopColor={ground} stopOpacity={0.85} />
            <Stop offset={1} stopColor={ground} stopOpacity={0.85} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </Animated.View>
  );
}
