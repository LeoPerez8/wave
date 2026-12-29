import { createContext, useContext } from "react";

/** The screen's display and text density, from `TextDensityProvider`. */
export const TextDensity = createContext("");

/**
 * The key of a native text or text field. React Native gives a mounted text to Android again only
 * when its words or styles change, and marks a text input for layout without telling its parents,
 * so a new display or text size left it at the old one (#2749, #2834): a new key draws it again.
 * One provider follows both densities, so a text only reads it.
 */
export const useTextDensity = (): string => useContext(TextDensity);
