import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useRef, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Animated, {
  Easing,
  LayoutAnimationConfig,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

export const enterContent = () => {
  "worklet";
  return {
    initialValues: { opacity: 0 },
    animations: { opacity: withTiming(1, { duration: MOTION_MS.tabSwitch }) },
  };
};
export const leaveContent = () => {
  "worklet";
  return {
    initialValues: { opacity: 1 },
    animations: { opacity: withTiming(0, { duration: MOTION_MS.skipOut }) },
  };
};

/**
 * Keep this slot mounted across changes (including null). The inner view measures its
 * natural size even during a collapse. Only the clipping frame changes height, so
 * siblings follow and an interruption starts from the current height. Set swapKey for
 * discrete replacements only: a changing count must not remount a focused child.
 */
export function MotionSlot({
  children,
  swapKey,
  active = true,
}: {
  children?: ReactNode;
  swapKey?: string | number | undefined;
  active?: boolean | undefined;
}) {
  const reduced = useReducedMotion();
  const moving = active && !reduced;
  const last = useRef<number | undefined>(undefined);
  const height = useSharedValue<number | undefined>(undefined);
  const frame = useAnimatedStyle(() => ({ height: height.get() }));
  const measure = useCallback(
    ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
      const next = layout.height;
      const previous = last.current;
      if (previous === next) return;
      last.current = next;
      height.set(
        moving && previous !== undefined
          ? withTiming(next, { duration: MOTION_MS.skipIn, easing: Easing.out(Easing.exp) })
          : next,
      );
    },
    [height, moving],
  );
  useLayoutEffect(() => {
    if (!moving) height.set(last.current);
  }, [moving, height]);
  return (
    <Animated.View style={[{ overflow: "hidden" }, frame]}>
      <View collapsable={false} style={{ flexShrink: 0 }} onLayout={measure}>
        <LayoutAnimationConfig skipEntering>
          {children != null && children !== false && (
            <Animated.View
              key={swapKey}
              entering={moving ? enterContent : undefined}
              exiting={moving ? leaveContent : undefined}
            >
              {children}
            </Animated.View>
          )}
        </LayoutAnimationConfig>
      </View>
    </Animated.View>
  );
}
