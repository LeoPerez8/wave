import { useLocalisation } from "@/localisation/localisation";
import IconX from "@tabler/icons-react-native/IconX";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MOTION_MS } from "@wave/core";
import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { measureRectNow } from "@/motion/measureRect";
import { stretch } from "@/nowPlaying/playerMorphGeometry";

/** The room a share preview has to fit its image into. */
interface PreviewArea {
  readonly width: number;
  readonly height: number;
}

/**
 * A share preview's frame, over everything: Close at the top, then the area
 * the image is fitted into, measured, with [renderPreview] drawn in it once
 * it has room; [children] goes under it (the destinations row).
 * [arrival]: how far a flight that brings the image here has come, which the ground and Close
 * follow in and out; without one the frame is simply there. [closing] while it goes.
 */
export function SharePreviewFrame({
  onClose,
  renderPreview,
  onFrameReady,
  closing = false,
  arrival,
  children,
}: {
  onClose: () => void;
  renderPreview: (area: PreviewArea) => ReactNode;
  onFrameReady?: (ready: boolean) => void;
  closing?: boolean | undefined;
  arrival?: SharedValue<number> | undefined;
  children: ReactNode;
}) {
  const { strings } = useLocalisation();
  const insets = useSafeAreaInsets();
  const [area, setArea] = useState<PreviewArea | null>(null);
  const preview = useRef<ComponentRef<typeof View>>(null);
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);
  const closingStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  const fades = closing && arrival === undefined;
  useEffect(() => {
    opacity.set(
      fades && !reduced
        ? withTiming(0, timingConfig(motionDuration(MOTION_MS.skipOut)))
        : Number(!fades),
    );
  }, [fades, opacity, reduced]);
  const ground = useAnimatedStyle(() => ({
    opacity: arrival === undefined ? 1 : stretch(arrival.get(), 0, 0.4),
  }));
  const close = useAnimatedStyle(() => ({
    opacity: arrival === undefined ? 1 : stretch(arrival.get(), 0.4, 0.8),
  }));
  const room = useRef<ComponentRef<typeof View>>(null);
  const fit = useCallback((width: number, height: number) => {
    const next = { width: width - grid.margin * 4, height: height - CELL * 4 };
    setArea((last) =>
      last !== null &&
      Math.abs(last.width - next.width) < 1 &&
      Math.abs(last.height - next.height) < 1
        ? last
        : next,
    );
  }, []);
  // In the opening commit, so what flies to the image finds it there.
  useLayoutEffect(() => {
    const rect = measureRectNow(room.current);
    if (rect !== undefined) fit(rect.right - rect.left, rect.bottom - rect.top);
  }, [fit]);
  useEffect(() => {
    if (preview.current !== null)
      AccessibilityInfo.sendAccessibilityEvent(preview.current, "focus");
  }, []);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents={closing ? "none" : "auto"}>
      <Animated.View
        ref={preview}
        accessibilityViewIsModal
        accessibilityLabel={strings.share.preview}
        style={[
          StyleSheet.absoluteFill,
          { paddingTop: insets.top, paddingBottom: insets.bottom + CELL * 3 },
          closingStyle,
        ]}
        onLayout={() => onFrameReady?.(measureRectNow(preview.current) !== undefined)}
      >
        <Animated.View className="bg-background" style={[StyleSheet.absoluteFill, ground]} />
        <Animated.View
          className="flex-row items-center"
          style={[{ height: CELL * 7, paddingHorizontal: grid.margin - 12 }, close]}
        >
          <IconButton icon={IconX} label={strings.share.close} onPress={onClose} />
        </Animated.View>
        <View
          ref={room}
          collapsable={false}
          className="flex-1 items-center justify-center"
          style={{ paddingHorizontal: grid.margin * 2, paddingVertical: CELL * 2 }}
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            fit(width, height);
          }}
        >
          {area !== null && area.width > 0 && area.height > 0 && renderPreview(area)}
        </View>
        {children}
      </Animated.View>
    </View>
  );
}
