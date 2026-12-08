import { useSyncExternalStore } from "react";

/**
 * The desktop canvas has no on-screen keyboard taking space from an overlay:
 * 0, unless a scenario simulates one (`setCanvasKeyboardHeight`) to show what
 * rides above it (#1946).
 */
let height = 0;
const listeners = new Set<() => void>();

/** A canvas scenario's simulated keyboard, in dp; 0 puts it away. */
export function setCanvasKeyboardHeight(next: number): void {
  height = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const ignore = (): (() => void) => () => {};
const closed = (): number => 0;
const now = (): number => height;

export const useKeyboardHeight = (follow = true): number =>
  useSyncExternalStore(follow ? subscribe : ignore, follow ? now : closed);
