import type { HomeSectionId } from "@wave/core";
import { useSyncExternalStore } from "react";

// Keep the most recent layout even when the editor opens from Settings.
// A measured zero means the shelf actually drew nothing.
let heights: Partial<Record<HomeSectionId, number>> = {};
const listeners = new Set<() => void>();
export function recordHomeHeight(id: HomeSectionId, height: number) {
  if (heights[id] === height) return;
  heights = { ...heights, [id]: height };
  for (const notify of listeners) notify();
}
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
};
export const useHomeHeights = () => useSyncExternalStore(subscribe, () => heights);
