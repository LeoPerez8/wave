import { useLayoutEffect, useRef, type ComponentRef, type ReactNode } from "react";
import { type ViewProps } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";

import { measureRectNow } from "./measureRect";
import { artworkTransform, takeArtworkOpening } from "./measuredArtwork";
import { motionDuration, timingConfig } from "./motionDuration";

const OPEN_MS = motionDuration(420);

/** Animate an explicitly opened piece of art from its measured source into its measured page box. */
export function ArtworkOpeningView({
  openingKey,
  uri,
  children,
  ...viewProps
}: ViewProps & { openingKey: string; uri: string | undefined; children: ReactNode }) {
  const ref = useRef<ComponentRef<typeof Animated.View>>(null);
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
  useLayoutEffect(() => {
    const source = takeArtworkOpening(openingKey, uri);
    const destination = measureRectNow(ref.current);
    if (source === undefined || destination === undefined) return;
    const from = artworkTransform(source.frame, destination);
    x.set(from.translateX);
    y.set(from.translateY);
    sx.set(from.scaleX);
    sy.set(from.scaleY);
    x.set(withTiming(0, timingConfig(OPEN_MS)));
    y.set(withTiming(0, timingConfig(OPEN_MS)));
    sx.set(withTiming(1, timingConfig(OPEN_MS)));
    sy.set(withTiming(1, timingConfig(OPEN_MS)));
  }, [openingKey, uri, x, y, sx, sy]);
  return (
    <Animated.View ref={ref} style={style} {...viewProps}>
      {children}
    </Animated.View>
  );
}
