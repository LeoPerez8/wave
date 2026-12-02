import { createContext, useContext } from "react";

/**
 * The key of the screen a component is on (its route's), or undefined outside any screen (an
 * overlay above the navigator). Each stack's `screenLayout` and the tab renderer provide it, so
 * a screen reads its key without reading its route from the navigator (#1658): a key never
 * changes, while the route objects around a screen are new on every navigation, and React renders
 * every reader of a context whose provider above it changed value.
 */
export const ScreenKey = createContext<string | undefined>(undefined);

/** The calling component's screen key (`ScreenKey`). */
export const useScreenKey = (): string | undefined => useContext(ScreenKey);
