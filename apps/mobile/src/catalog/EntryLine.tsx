import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { Text } from "@/components/Text";
import { ENTRY } from "@/motion/entry";
import { MotionSwap } from "@/motion/MotionSwap";

import { CELL } from "./grid";

/**
 * An entry's line under its label. Shown from the start, it is simply laid
 * out, so the card measures its full height as it opens. Shown or hidden
 * later, the row's room for it eases open to the line's measured height (or
 * closed) while the line fades, so the card grows and shrinks without a jump;
 * with reduce motion the room opens at once and the line only fades. Other text fades in place,
 * and the room follows its height.
 */
const LINE = { flexShrink: 0, paddingTop: CELL / 4 } as const;

export function EntryLine({
  text,
  shown,
  arrives = false,
  size = "subheadline",
}: {
  text: string;
  shown: boolean;
  /** It came to an entry already on screen, so it opens its room as one shown later does. */
  arrives?: boolean | undefined;
  /** Its type size: Subheadline under an entry's Title 3, Footnote under a menu row's Body. */
  size?: "subheadline" | "footnote";
}) {
  const reduceMotion = useReducedMotion();
  const [shownAtFirst] = useState(shown && !arrives);
  // The line's own height, measured even while the row gives it no room.
  const height = useSharedValue(0);
  const measured = useRef(false);
  const room = useSharedValue(shownAtFirst ? 1 : 0);
  const opacity = useSharedValue(shownAtFirst ? 1 : 0);

  useEffect(() => {
    const to = shown ? 1 : 0;
    room.set(reduceMotion ? to : withTiming(to, { duration: ENTRY.riseMs, easing: ENTRY.ease }));
    opacity.set(
      withTiming(to, {
        duration: reduceMotion ? ENTRY.fadeMs : ENTRY.riseMs,
        easing: ENTRY.ease,
      }),
    );
  }, [shown, reduceMotion, room, opacity]);

  const style = useAnimatedStyle(() => {
    const measured = height.get();
    // Not measured yet: a line shown from the start takes its natural room, a hidden one none.
    if (measured === 0)
      return shownAtFirst ? { opacity: opacity.get() } : { height: 0, opacity: 0 };
    return { height: measured * room.get(), opacity: opacity.get() };
  });

  return (
    // The row's hint already reads it to screen readers.
    <Animated.View
      className="overflow-hidden"
      style={style}
      importantForAccessibility="no-hide-descendants"
    >
      {/* Never shrunk by the room around it, so it reports its full height. */}
      <View
        style={LINE}
        onLayout={({ nativeEvent: { layout } }) => {
          height.set(
            reduceMotion || !measured.current
              ? layout.height
              : withTiming(layout.height, { duration: ENTRY.riseMs, easing: ENTRY.ease }),
          );
          measured.current = true;
        }}
      >
        <MotionSwap swapKey={text} wraps>
          <Text variant={size} tone="secondary">
            {text}
          </Text>
        </MotionSwap>
      </View>
    </Animated.View>
  );
}
