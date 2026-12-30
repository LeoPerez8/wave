import { useCallback, useEffect, useRef, type ComponentRef, type ReactNode } from "react";
import { useFocusEffect } from "expo-router";
import { type LayoutChangeEvent, type ViewProps } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { measureRectNow } from "./measureRect";
import {
  artworkTransform,
  clearArtworkReturnTarget,
  settleArtworkReturn,
  takeArtworkOpening,
} from "./measuredArtwork";
import { motionDuration, timingConfig, useReducedMotion } from "./motionDuration";

/** Animate an explicitly opened piece of art from its measured source into its measured page box. */
export function ArtworkOpeningView({
  openingKey,
  uri,
  children,
  ...viewProps
}: ViewProps & { openingKey: string; uri: string | undefined; children: ReactNode }) {
  const ref = useRef<ComponentRef<typeof Animated.View>>(null);
  const reduced = useReducedMotion();
  const reducedRef = useRef(reduced);
  useEffect(() => {
    reducedRef.current = reduced;
  }, [reduced]);
  const started = useRef(false);
  const blurredFrame = useRef<ReturnType<typeof measureRectNow>>(undefined);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const sx = useSharedValue(1);
  const sy = useSharedValue(1);
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: x.value },
      { translateY: y.value },
      { scaleX: sx.value },
      { scaleY: sy.value },
    ],
  }));
  const run = useCallback(
    (from: ReturnType<typeof artworkTransform>) => {
      if (reducedRef.current) return;
      x.set(from.translateX);
      y.set(from.translateY);
      sx.set(from.scaleX);
      sy.set(from.scaleY);
      const duration = motionDuration(420);
      x.set(withTiming(0, timingConfig(duration)));
      y.set(withTiming(0, timingConfig(duration)));
      sx.set(withTiming(1, timingConfig(duration)));
      sy.set(withTiming(1, timingConfig(duration)));
    },
    [x, y, sx, sy],
  );
  const start = useCallback(() => {
    if (started.current) return;
    const destination = measureRectNow(ref.current);
    if (destination === undefined) return;
    const source = takeArtworkOpening(openingKey, uri, destination);
    started.current = true;
    if (source !== undefined) run(artworkTransform(source.frame, destination));
    else clearArtworkReturnTarget(openingKey);
  }, [openingKey, uri, run]);
  useFocusEffect(
    useCallback(() => {
      start();
      return () => {
        blurredFrame.current = measureRectNow(ref.current);
        settleArtworkReturn(openingKey, blurredFrame.current);
      };
    }, [openingKey, start]),
  );
  const onLayout = useCallback((_event: LayoutChangeEvent) => start(), [start]);
  useEffect(() => {
    if (!reduced) return;
    x.set(0);
    y.set(0);
    sx.set(1);
    sy.set(1);
  }, [reduced, x, y, sx, sy]);
  return (
    <Animated.View
      ref={ref}
      onLayout={onLayout}
      style={[{ overflow: "visible" }, style]}
      {...viewProps}
    >
      {children}
    </Animated.View>
  );
}
