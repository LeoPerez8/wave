import { useLocalisation } from "@/localisation/localisation";
import IconX from "@tabler/icons-react-native/IconX";
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from "react";
import { AccessibilityInfo, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MOTION_MS } from "@wave/core";
import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { measureRectNow } from "@/motion/measureRect";
import type { OverlayRect } from "@wave/core";

/** The room a share preview has to fit its image into. */
interface PreviewArea {
  readonly width: number;
  readonly height: number;
}

/**
 * A share preview's frame, over everything: Close at the top, then the area
 * the image is fitted into, measured, with [renderPreview] drawn in it once
 * it has room; [children] goes under it (the destinations row).
 */
export function SharePreviewFrame({
  onClose,
  renderPreview,
  renderOverlay,
  onFrameReady,
  closing = false,
  children,
}: {
  onClose: () => void;
  renderPreview: (area: PreviewArea) => ReactNode;
  renderOverlay?: ((frame: OverlayRect | undefined) => ReactNode) | undefined;
  onFrameReady?: (ready: boolean) => void;
  closing?: boolean | undefined;
  children: ReactNode;
}) {
  const { strings } = useLocalisation();
  const insets = useSafeAreaInsets();
  const [area, setArea] = useState<PreviewArea | null>(null);
  const [frame, setFrame] = useState<OverlayRect | undefined>();
  const preview = useRef<ComponentRef<typeof View>>(null);
  const reduced = useReducedMotion();
  const opacity = useSharedValue(1);
  const closingStyle = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  useEffect(() => {
    opacity.set(
      closing && !reduced
        ? withTiming(0, timingConfig(motionDuration(MOTION_MS.skipOut)))
        : Number(!closing),
    );
  }, [closing, opacity, reduced]);
  useEffect(() => {
    if (preview.current !== null)
      AccessibilityInfo.sendAccessibilityEvent(preview.current, "focus");
  }, []);

  return (
    <View style={StyleSheet.absoluteFill}>
      <Animated.View
        ref={preview}
        accessibilityViewIsModal
        accessibilityLabel={strings.share.preview}
        className="bg-background"
        style={[
          StyleSheet.absoluteFill,
          { paddingTop: insets.top, paddingBottom: insets.bottom + CELL * 3 },
          closingStyle,
        ]}
        onLayout={() => {
          const measured = measureRectNow(preview.current);
          setFrame(measured);
          onFrameReady?.(measured !== undefined);
        }}
      >
        <View
          className="flex-row items-center"
          style={{ height: CELL * 7, paddingHorizontal: grid.margin - 12 }}
        >
          <IconButton icon={IconX} label={strings.share.close} onPress={onClose} />
        </View>
        <View
          className="flex-1 items-center justify-center"
          style={{ paddingHorizontal: grid.margin * 2, paddingVertical: CELL * 2 }}
          onLayout={(event) => {
            const { width, height } = event.nativeEvent.layout;
            setArea({ width: width - grid.margin * 4, height: height - CELL * 4 });
          }}
        >
          {area !== null && area.width > 0 && area.height > 0 && renderPreview(area)}
        </View>
        {children}
      </Animated.View>
      {renderOverlay?.(frame)}
    </View>
  );
}
