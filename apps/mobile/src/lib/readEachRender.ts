import { useSyncExternalStore } from "react";

const unfollowed = () => () => {};

/**
 * What [read] answers at each render, for something that can't be subscribed to. Called straight
 * in the render, the React Compiler would keep its first answer (#2638). It re-renders nothing on
 * its own: [read] gives the same value while nothing changed.
 */
export const useReadEachRender = <A>(read: () => A): A => useSyncExternalStore(unfollowed, read);
