import type { SelectionChromeEdges } from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import { useCallback, useEffect, useRef, type ComponentRef } from "react";
import type { View } from "react-native";

import { measureRect } from "@/motion/measureRect";

/**
 * Where selection mode's header and bar sit in the window now (Core's `SelectionChromeEdges`),
 * as each last laid out: drag-select's edge zones start under the one and above the other
 * (`useDragSelect`, Core's `coveredEdges`). Measured, so a heading that wraps at large text moves
 * the top zone down with it.
 */
export const selectionChromeEdges = makeExternalStore<SelectionChromeEdges>({});

/**
 * The header's (`headerBottom`, its foot) or the bar's (`barTop`, its top edge) side of
 * [selectionChromeEdges]: give the view [ref] and [onLayout]. Its place is forgotten as it goes,
 * unless another view placed it since.
 */
export function useSelectionChromeEdge(edge: keyof SelectionChromeEdges) {
  const ref = useRef<ComponentRef<typeof View>>(null);
  const placed = useRef<number | undefined>(undefined);
  // Measured after layout: the web canvas answers `measureInWindow` a moment later.
  const onLayout = useCallback(() => {
    void measureRect(ref.current).then((rect) => {
      const at = rect === undefined ? undefined : edge === "headerBottom" ? rect.bottom : rect.top;
      placed.current = at;
      if (selectionChromeEdges.get()[edge] !== at) {
        selectionChromeEdges.set({ ...selectionChromeEdges.get(), [edge]: at });
      }
    });
  }, [edge]);
  useEffect(
    () => () => {
      const at = placed.current;
      if (at === undefined || selectionChromeEdges.get()[edge] !== at) return;
      selectionChromeEdges.set({ ...selectionChromeEdges.get(), [edge]: undefined });
    },
    [edge],
  );
  return { ref, onLayout };
}
