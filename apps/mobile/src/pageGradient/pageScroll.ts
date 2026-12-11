import { createContext, useContext } from "react";
import type { SharedValue } from "react-native-reanimated";

/**
 * A screen's main list scroll, for its page-top gradient to move with and its header's title to
 * shrink with (`PageGradientScope` provides it, `useListScroll` writes it).
 */
export const PageScroll = createContext<SharedValue<number> | null>(null);

/** The scope's scroll, for the page's main list to write (`useListScroll`); null outside one. */
export const usePageScroll = (): SharedValue<number> | null => useContext(PageScroll);

/**
 * Where the screen's main list opens (past a hidden Find field), so the header's title stays
 * full size until the list scrolls past it; `useListScroll` writes it.
 */
export const PageScrollStart = createContext<SharedValue<number> | null>(null);

/** The scope's opening scroll; null outside one. */
export const usePageScrollStart = (): SharedValue<number> | null => useContext(PageScrollStart);
