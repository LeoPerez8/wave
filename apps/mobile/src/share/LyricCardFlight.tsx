import { useEffect } from "react";
import { Image, StyleSheet, View } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { Text } from "@/components/Text";
import { motionDuration, timingConfig } from "@/motion/motionDuration";
import { lyricCardInk, RADIUS } from "@wave/core";

import type { LyricCardContent } from "./lyricCard";
import type { LyricMotionItem } from "@/nowPlaying/lyricsMotion";

const FLIGHT_MS = 435;

function FlyingPart({
  item,
  content,
  colour,
  frame,
  progress,
}: {
  item: LyricMotionItem;
  content: LyricCardContent;
  colour: string;
  frame: { left: number; top: number };
  progress: ReturnType<typeof useSharedValue<number>>;
}) {
  const fromWidth = item.from.right - item.from.left;
  const fromHeight = item.from.bottom - item.from.top;
  const toWidth = item.to.right - item.to.left;
  const toHeight = item.to.bottom - item.to.top;
  const lineIndex = item.key.startsWith("line:") ? Number(item.key.slice(5)) : null;
  const style = useAnimatedStyle(() => {
    const at = progress.get();
    return {
      transform: [
        { translateX: (item.to.left - item.from.left + (toWidth - fromWidth) / 2) * at },
        { translateY: (item.to.top - item.from.top + (toHeight - fromHeight) / 2) * at },
        { scaleX: fromWidth > 0 ? 1 + (toWidth / fromWidth - 1) * at : 1 },
        { scaleY: fromHeight > 0 ? 1 + (toHeight / fromHeight - 1) * at : 1 },
      ],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      accessible={false}
      style={[
        {
          position: "absolute",
          left: item.from.left - frame.left,
          top: item.from.top - frame.top,
          width: fromWidth,
          height: fromHeight,
          justifyContent: "center",
        },
        style,
      ]}
    >
      {lineIndex === null ? (
        content.artworkUri === undefined ? (
          <View className="flex-1 bg-fill" style={{ borderRadius: RADIUS.row }} />
        ) : (
          <Image
            source={{ uri: content.artworkUri }}
            resizeMode="cover"
            style={[StyleSheet.absoluteFill, { borderRadius: RADIUS.row }]}
          />
        )
      ) : (
        <Text
          verbatim
          variant="title2"
          weight={500}
          tone="none"
          style={{ color: lyricCardInk(colour) }}
        >
          {content.lines[lineIndex] ?? ""}
        </Text>
      )}
    </Animated.View>
  );
}

/** Measured cover and selected-line clones travel between the lyric list and card. */
export function LyricCardFlight({
  items,
  content,
  colour,
  frame,
  reverse,
  onComplete,
}: {
  items: readonly LyricMotionItem[];
  content: LyricCardContent;
  colour: string;
  frame: { left: number; top: number };
  reverse: boolean;
  onComplete: () => void;
}) {
  const progress = useSharedValue(reverse ? 1 : 0);
  useEffect(() => {
    progress.set(
      withTiming(
        reverse ? 0 : 1,
        { ...timingConfig(motionDuration(FLIGHT_MS)), easing: Easing.out(Easing.cubic) },
        (finished) => {
          if (finished) scheduleOnRN(onComplete);
        },
      ),
    );
    return () => cancelAnimation(progress);
  }, [onComplete, progress, reverse]);

  return (
    <View pointerEvents="none" accessibilityElementsHidden style={StyleSheet.absoluteFill}>
      {items.map((item) => (
        <FlyingPart
          key={item.key}
          item={item}
          content={content}
          colour={colour}
          frame={frame}
          progress={progress}
        />
      ))}
    </View>
  );
}
