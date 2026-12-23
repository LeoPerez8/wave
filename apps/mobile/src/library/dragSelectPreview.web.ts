import { selectionOf } from "@wave/core";
import { useEffect, useLayoutEffect, useRef } from "react";

import type { DragSelectPreview } from "./dragSelectPreviewOptions.ts";

declare global {
  interface Window {
    /** Canvas only: the list starts selecting with the rows at [indexes] checked. */
    waveCanvasSelect?: ((indexes: readonly number[]) => void) | undefined;
  }
}

/**
 * Drag-select's canvas scenarios (`canvas/selectionScenarios.ts`): the list (Songs, an album, a
 * playlist, Listening History) offers the page a way to start selecting with chosen rows checked, since a held press
 * opens no menu in the browser. The browser's pointer then drives the drag through the real
 * gesture.
 */
export function useDragSelectPreview<T>({
  rows,
  keyOf,
  start,
  selection,
  ready,
}: DragSelectPreview<T>): void {
  const latest = useRef({ rows, keyOf, start, selection });
  useLayoutEffect(() => {
    latest.current = { rows, keyOf, start, selection };
  });
  const pending = useRef<readonly number[] | null>(null);
  useEffect(() => {
    if (!ready) return;
    window.waveCanvasSelect = (indexes) => {
      const { rows: shown, start: begin, selection: list } = latest.current;
      const first = shown[indexes[0]!];
      if (first === undefined) return;
      if (!list.selecting) {
        pending.current = indexes;
        begin(first);
        return;
      }
      list.set(keysAt(latest.current, indexes));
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
    selection.set(keysAt(latest.current, indexes));
  }, [selection]);
}

/** The selection of [rows]' rows at [indexes]. */
const keysAt = <T>(
  { rows, keyOf }: Pick<DragSelectPreview<T>, "rows" | "keyOf">,
  indexes: readonly number[],
) => selectionOf(indexes.flatMap((index) => (index in rows ? [keyOf(rows[index]!)] : [])));
