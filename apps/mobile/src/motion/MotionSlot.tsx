import {
  layoutDuration,
  motionDuration,
  timingConfig,
  useReducedMotion,
} from "@/motion/motionDuration";
import { MOTION_MS } from "@wave/core";
import { useCallback, useLayoutEffect, useRef, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  type EntryAnimationsValues,
  type ExitAnimationsValues,
  LayoutAnimationConfig,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { SLOT_OVERFLOW } from "./slotOverflow";

// Native layout gives global bounds for mounted cells, including those parked offscreen.
// A renderer without those measurements still gets the regular fade.
function outside(start?: number, size?: number, limit?: number) {
  "worklet";
  return (
    start !== undefined &&
    limit !== undefined &&
    limit > 0 &&
    (start >= limit || (size !== undefined && start + size <= 0))
  );
}

export const enterContent = (frame?: Partial<EntryAnimationsValues>) => {
  "worklet";
  const duration = layoutDuration(MOTION_MS.tabSwitch);
  if (!duration) return { initialValues: {}, animations: {} };
  if (
    frame &&
    (outside(frame.targetGlobalOriginY, frame.targetHeight, frame.windowHeight) ||
      outside(frame.targetGlobalOriginX, frame.targetWidth, frame.windowWidth))
  )
    return { initialValues: {}, animations: {} };
  return {
    initialValues: { opacity: 0 },
    animations: { opacity: withTiming(1, timingConfig(duration)) },
  };
};
export const leaveContent = (frame?: Partial<ExitAnimationsValues>) => {
  "worklet";
  const duration = layoutDuration(MOTION_MS.skipOut);
  if (!duration) return { initialValues: {}, animations: {} };
  if (
    frame &&
    (outside(frame.currentGlobalOriginY, frame.currentHeight, frame.windowHeight) ||
      outside(frame.currentGlobalOriginX, frame.currentWidth, frame.windowWidth))
  )
    return { initialValues: {}, animations: {} };
  return {
    initialValues: { opacity: 1 },
    animations: { opacity: withTiming(0, timingConfig(duration)) },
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
  heightDelta,
}: {
  children?: ReactNode;
  swapKey?: string | number | undefined;
  active?: boolean | undefined;
  /** A child can preview its pending height without resizing the measured view on every frame. */
  heightDelta?: SharedValue<number> | undefined;
}) {
  const reduced = useReducedMotion();
  const moving = active && !reduced;
  const last = useRef<number | undefined>(undefined);
  const height = useSharedValue<number | undefined>(undefined);
  const frame = useAnimatedStyle(() => {
    const natural = height.get();
    return { height: heightDelta && natural !== undefined ? natural + heightDelta.get() : natural };
  });
  const measure = useCallback(
    ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
      const next = layout.height;
      const previous = last.current;
      if (previous === next) return;
      // Where the slot is centred, its own height moves the content by fractions of a pixel, and
      // the same content measures a pixel more or less. Following that would restart the move for
      // ever, each restart adding to the error until the content blinks out. A preview still
      // needs its handover.
      if (!heightDelta && previous !== undefined && Math.abs(next - previous) < 1) return;
      last.current = next;
      // Hand the preview back to natural layout once, retaining the slot's enter/exit animation.
      if (heightDelta) {
        heightDelta.set(0);
        if (previous && next > 0) {
          height.set(next);
          return;
        }
      }
      height.set(
        moving && previous !== undefined
          ? withTiming(next, {
              ...timingConfig(motionDuration(MOTION_MS.skipIn)),
              easing: Easing.out(Easing.exp),
            })
          : next,
      );
    },
    [height, moving, heightDelta],
  );
  useLayoutEffect(() => {
    if (!moving) height.set(last.current);
  }, [moving, height]);
  return (
    <Animated.View style={[{ overflow: SLOT_OVERFLOW }, frame]}>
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
