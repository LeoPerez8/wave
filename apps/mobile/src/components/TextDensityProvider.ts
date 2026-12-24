import { createElement, type ReactNode } from "react";
import { useWindowDimensions } from "react-native";

import { TextDensity } from "./textDensity";

/** Tells every text inside it the screen's density, which Android's display size changes. */
export function TextDensityProvider({ children }: { children?: ReactNode }) {
  return createElement(TextDensity.Provider, { value: useWindowDimensions().scale }, children);
}
