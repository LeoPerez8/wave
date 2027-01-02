import { requireNativeView } from "expo";
import { Platform, processColor, type ViewProps } from "react-native";

interface Props extends ViewProps {
  /** Each painted over the last, as react-native-svg paints them. */
  paths: readonly string[];
  /** In the icon's 24 units; 0 fills the paths. */
  stroke: number;
  ink: ReturnType<typeof processColor>;
}

/** A row's icon in one native view (#3487), or null on an older binary and on the canvas. */
export const NativeRowIcon =
  Platform.OS === "android" && globalThis.expo?.getViewConfig?.("WaveNative", "RowIcon")
    ? requireNativeView<Props>("WaveNative", "RowIcon")
    : null;

/** A colour as the view takes it. */
export const rowIconInk = (color: string): Props["ink"] => processColor(color);
