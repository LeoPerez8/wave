import { canvasDevice } from "@wave/core";
import { useLayoutEffect } from "react";
import { View } from "react-native";
import type { NativeSafeAreaProviderProps } from "react-native-safe-area-context";
import { getCanvasParams } from "./params";

/** Keep the real safe-area contexts, replacing only the browser's inset measurement. */
export function NativeSafeAreaProvider({
  children,
  style,
  onInsetsChange,
}: NativeSafeAreaProviderProps) {
  const device = canvasDevice(getCanvasParams().device);
  useLayoutEffect(() => {
    onInsetsChange({
      nativeEvent: {
        frame: { x: 0, y: 0, width: device.width, height: device.height },
        insets: { ...device.insets, left: 0, right: 0 },
      },
    } as Parameters<typeof onInsetsChange>[0]);
  }, [device, onInsetsChange]);
  return <View style={style}>{children}</View>;
}
