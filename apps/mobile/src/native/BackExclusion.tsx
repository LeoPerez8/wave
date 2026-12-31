import { requireNativeView } from "expo";
import { Platform, StyleSheet, type ViewProps } from "react-native";

/** Older binaries lack the view: Back keeps the screen's edge there, as before. */
const Exclusion =
  Platform.OS === "android" && globalThis.expo?.getViewConfig?.("WaveNative", "BackExclusion")
    ? requireNativeView<ViewProps>("WaveNative", "BackExclusion")
    : null;

/** Fills its parent, where a drag from the screen's edge isn't Android's Back. */
export function BackExclusion() {
  if (Exclusion === null) return null;
  return <Exclusion pointerEvents="none" style={StyleSheet.absoluteFill} />;
}
