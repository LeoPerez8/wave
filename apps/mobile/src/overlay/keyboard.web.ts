import { useSyncExternalStore } from "react";

/**
 * The desktop canvas has no on-screen keyboard: 0, unless a scenario simulates
 * one (`setCanvasKeyboardHeight`, #1936's mock) to show what rides above it.
 */
let height = 0;
const listeners = new Set<() => void>();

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
const closed = (): number => 0;
const ignore = (): (() => void) => () => {};

export const useKeyboardHeight = (follow = true): number =>
  useSyncExternalStore(follow ? subscribe : ignore, follow ? () => height : closed);
