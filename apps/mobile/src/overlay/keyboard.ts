import { useSyncExternalStore } from "react";
import { Keyboard } from "react-native";

const subscribe = (changed: () => void): (() => void) => {
  // Android only sends the "did" events; it re-sends Show when the height changes.
  const show = Keyboard.addListener("keyboardDidShow", changed);
  const hide = Keyboard.addListener("keyboardDidHide", changed);
  return () => {
    show.remove();
    hide.remove();
  };
};
const height = (): number => Keyboard.metrics()?.height ?? 0;

const ignore = (): (() => void) => () => {};
const closed = (): number => 0;

/**
 * How tall the on-screen keyboard is, in dp, above the navigation bar; 0 when
 * it's closed. Wave draws edge to edge, so the keyboard covers the window
 * rather than shrinking it, and cards move clear of it themselves. A card that
 * doesn't [follow] it (a menu) reads and hears nothing of it: 0 (#1642).
 */
export const useKeyboardHeight = (follow = true): number =>
  useSyncExternalStore(follow ? subscribe : ignore, follow ? height : closed);
