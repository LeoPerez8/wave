import { easeOutExpo } from "@/motion/easeOutExpo";
import {
  layoutDuration,
  motionDuration,
  timingConfig,
  useReducedMotion,
} from "@/motion/motionDuration";
import { MOTION_MS } from "@wave/core";
import { useCallback, useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { View, type LayoutChangeEvent } from "react-native";
import Animated, {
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
  ownHeight = false,
}: {
  children?: ReactNode;
  swapKey?: string | number | undefined;
  active?: boolean | undefined;
  /** A child can preview its pending height without resizing the measured view on every frame. */
  heightDelta?: SharedValue<number> | undefined;
  /**
   * What it shows now moves its own height (a card opening in it): once that has arrived the frame
   * takes it as it is. Following it from here would run late, and cut its foot (#3358).
   */
  ownHeight?: boolean | undefined;
}) {
  const reduced = useReducedMotion();
  const moving = active && !reduced;
  const last = useRef<number | undefined>(undefined);
  const height = useSharedValue<number | "auto" | undefined>(undefined);
  const free = useRef(false);
  const frame = useAnimatedStyle(() => {
    const natural = height.get();
    return {
      height: heightDelta && typeof natural === "number" ? natural + heightDelta.get() : natural,
    };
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
      if (free.current) return;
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
              easing: easeOutExpo,
            })
          : next,
      );
    },
    [height, moving, heightDelta],
  );
  useLayoutEffect(() => {
    if (!moving && !free.current) height.set(last.current);
  }, [moving, height]);
  useEffect(() => {
    if (!ownHeight) return undefined;
    const arrived = setTimeout(() => {
      free.current = true;
      height.set("auto");
    }, motionDuration(MOTION_MS.skipIn));
    return () => {
      clearTimeout(arrived);
      free.current = false;
      height.set(last.current);
    };
  }, [ownHeight, height]);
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
