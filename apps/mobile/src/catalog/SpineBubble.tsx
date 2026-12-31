import { MOTION_MS, RADIUS } from "@wave/core";
import { memo, useLayoutEffect } from "react";
import { PixelRatio, View } from "react-native";
import Animated, { useAnimatedStyle, withTiming, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { Text } from "@/components/Text";
import { ENTRY } from "@/motion/entry";
import { motionDuration, timingConfig } from "@/motion/motionDuration";

import { CELL, grid } from "./grid";

/** A letter's square, as wide as a date needs. */
const SIDE = CELL * 10;
/** A month in full takes a smaller type than a year. */
const TYPE = { letters: "index", years: "title1", months: "title2" } as const;
/** It sits this far left of the spine's touch target, clear of the thumb. */
const AWAY = CELL * 2;

/**
 * The place under the finger, large, beside it. Every place's word is one text, laid out once as
 * it mounts and moved a line at a time behind a window: a step of the finger moves two views on
 * the UI thread, and renders and lays out nothing.
 */
export const SpineBubble = memo(function SpineBubble({
  words,
  kind,
  height,
  place,
  finger,
  open,
  mounted,
  held,
  drop,
}: {
  /** Each place's letter, or its date in full. */
  words: readonly string[];
  kind: keyof typeof TYPE;
  /** The spine's, which the bubble stays within. */
  height: number;
  /** The chosen place. */
  place: SharedValue<number>;
  /** The finger's height on the spine. */
  finger: SharedValue<number>;
  open: SharedValue<number>;
  /** Whether this bubble is there, for the UI thread. */
  mounted: SharedValue<boolean>;
  /** The letter under the finger; null once it has lifted. */
  held: SharedValue<string | null>;
  /** Takes this bubble away, unless a finger holds the spine again. */
  drop: () => void;
}) {
  // It opens only once it is there, so it never starts part of the way in, and only under a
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
  // Whole pixels, so the last word is as centred as the first.
  const line = PixelRatio.roundToNearestPixel(SIDE);
  const lowest = Math.max(0, height - line);
  const follow = useAnimatedStyle(() => ({
    opacity: open.get(),
    transform: [{ translateY: Math.min(lowest, Math.max(0, finger.get() - line / 2)) }],
  }));
  // As tall as all its lines: left to itself the text takes the window's height, and Android draws
  // no line outside a text's own box, so only the first place ever showed.
  const reel = { height: words.length * line };
  const turn = useAnimatedStyle(() => ({ transform: [{ translateY: -place.get() * line }] }));
  return (
    <Animated.View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      className="absolute top-0 overflow-hidden bg-background"
      style={[
        {
          right: grid.spineHit + AWAY,
          minWidth: line,
          height: line,
          borderRadius: RADIUS.overlay,
        },
        follow,
      ]}
    >
      <View className="bg-fill" style={{ height: line }}>
        <Animated.View style={[reel, turn]}>
          <Text
            variant={TYPE[kind]}
            allowFontScaling={false}
            className="text-center"
            style={{
              ...reel,
              lineHeight: line,
              paddingHorizontal: kind === "letters" ? 0 : CELL * 2,
            }}
          >
            {words.join("\n")}
          </Text>
        </Animated.View>
      </View>
    </Animated.View>
  );
});
