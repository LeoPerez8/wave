import { createContext, createElement, useContext, type ReactNode } from "react";
import { useWindowDimensions } from "react-native";

const TextDensity = createContext(0);

/** Tells every text inside it the screen's density, which Android's display size changes. */
export function TextDensityProvider({ children }: { children?: ReactNode }) {
  return createElement(TextDensity.Provider, { value: useWindowDimensions().scale }, children);
}

/**
 * The key of a native text. React Native gives a mounted text to Android again only when its words
 * or styles change, never for a new density, so a new display size left it at the old one
 * (#2749): a new key draws it again. One provider follows the density, so a text only reads it.
 */
export const useTextDensity = (): number => useContext(TextDensity);
