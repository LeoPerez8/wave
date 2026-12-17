import { useEffect, useMemo, useRef } from "react";
import type { ListSelection } from "@/selection/useListSelection";

export const previewRange = new URLSearchParams(location.search).get("state") ?? "";

// Simulate a filtered or unavailable row without changing the snapshot.
export const useRangeOptions = (ids: readonly number[], searching: boolean) => useMemo(() => ({
  shown: previewRange === "range-hidden" ? ids.slice(0,26) : ids,
  searching: searching || previewRange === "range-search",
  checkable: previewRange === "range-skipped" ? (id: number) => id !== ids[2] : undefined,
}), [ids, searching]);

export function useRangePreview(list: ListSelection<number>, ids: readonly number[], ready: boolean): void {
  const phase = useRef(0);
  useEffect(() => {
    if (!previewRange.startsWith("range-") || ids.length < 27) return;
    const reverse = previewRange === "range-back";
    if (phase.current === 0) {
      phase.current = 1;
      list.start(ids[reverse ? 5 : previewRange === "range-hidden" ? 26 : 0]!);
      return;
    }
    if (!list.selecting || !ready || phase.current !== 1) return;
    phase.current = 2;
    const end = ids[reverse ? 0 : 5]!;
    if (previewRange === "range-start") return;
    if (previewRange === "range-done") list.rangeNow(ids[26]!);
    else if (previewRange === "range-full") {
      list.rangeNow(end);
      list.rangeTo(ids[0]!);
    } else list.rangeTo(end);
  }, [ids, list, ready]);
}
