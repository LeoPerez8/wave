import { createElement, type ReactNode } from "react";
import { useWindowDimensions } from "react-native";

import { TextDensity } from "./textDensity";

/** Tells every text inside it the screen's display and text density. */
export function TextDensityProvider({ children }: { children?: ReactNode }) {
  const { scale, fontScale } = useWindowDimensions();
  return createElement(TextDensity.Provider, { value: `${scale}/${fontScale}` }, children);
}
