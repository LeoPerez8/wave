import { useEffect, useMemo, useState } from "react";
import type { SearchIndex, SearchResults } from "@wave/core";
import { whenFree } from "@/lib/backgroundWork";
import type { SearchHit } from "./searchIndex";

/** A later keystroke, download or Library snapshot cancels the unfinished query.
 * A partial ranking must never drive a tap or seed Core's prefix cache. */
export function useLocalResults(
  index: SearchIndex<SearchHit> | null,
  query: string,
  downloads: ReadonlySet<number>,
  limit: number,
) {
  const request = useMemo(() => {
    if (!index || !query.trim()) return null;
    const steps = index.searchSteps(query, {
      limit,
      skip:
        downloads.size === 0
          ? undefined
          : (hit) => hit.kind === "song" && downloads.has(hit.song.id),
    });
    // A short prefix refinement can finish in the first bounded slice.
    const first = steps.next();
    return { steps, first, token: Symbol() };
  }, [index, query, downloads, limit]);
  const [finished, setFinished] = useState<{
    token: symbol;
    results: SearchResults<SearchHit>;
  } | null>(null);
  useEffect(() => {
    if (!request || request.first.done) return;
    const { steps } = request;
    let cancel: () => void;
    const advance = () => {
      const deadline = performance.now() + 3;
      do {
        const part = steps.next();
        if (part.done) {
          setFinished({ token: request.token, results: part.value });
          return;
        }
      } while (performance.now() < deadline);
      cancel = whenFree(advance, "Local Search");
    };
    cancel = whenFree(advance, "Local Search");
    return () => cancel();
  }, [request]);
  if (!request) return null;
  if (request.first.done) return request.first.value;
  return finished?.token === request.token ? finished.results : null;
}
