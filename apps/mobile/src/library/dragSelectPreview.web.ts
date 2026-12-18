import { selectionOf } from "@wave/core";
import { useEffect, useLayoutEffect, useRef } from "react";

import type { ListSelection } from "@/selection/useListSelection";

declare global {
  interface Window {
    /** Canvas only: Songs starts selecting with the rows at [indexes] checked. */
    waveCanvasSelect?: ((indexes: readonly number[]) => void) | undefined;
  }
}

/**
 * Drag-select's canvas scenarios (`canvas/selectionScenarios.ts`): Songs offers the page a way
 * to start selecting with chosen rows checked, since a held press opens no menu in the browser.
 * The browser's pointer then drives the drag through the real gesture.
 */
export function useDragSelectPreview(
  selection: ListSelection<number>,
  ids: readonly number[],
  ready: boolean,
): void {
  const latest = useRef({ selection, ids });
  useLayoutEffect(() => {
    latest.current = { selection, ids };
  });
  const pending = useRef<readonly number[] | null>(null);
  useEffect(() => {
    if (!ready) return;
    window.waveCanvasSelect = (indexes) => {
      const { selection: list, ids: rows } = latest.current;
      const first = rows[indexes[0]!];
      if (first === undefined) return;
      if (!list.selecting) {
        pending.current = indexes;
        list.start(first);
        return;
      }
      list.set(selectionOf(indexes.map((index) => String(rows[index]))));
    };
    return () => {
      window.waveCanvasSelect = undefined;
    };
  }, [ready]);
  // Selecting started: check the rest of the rows asked for.
  useEffect(() => {
    const indexes = pending.current;
    if (indexes === null || !selection.selecting) return;
    pending.current = null;
    selection.set(selectionOf(indexes.map((index) => String(ids[index]))));
  }, [selection, ids]);
}
