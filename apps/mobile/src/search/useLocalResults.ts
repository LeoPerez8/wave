import { useEffect, useMemo, useState } from "react";
import type { SearchIndex, SearchResults } from "@wave/core";
import type { SearchHit } from "./searchIndex";

/** A later keystroke, download or Library snapshot cancels the unfinished query.
 * A partial ranking must never drive a tap or seed Core's prefix cache. */
export function useLocalResults(
  index: SearchIndex<SearchHit> | null,
  query: string,
  downloads: ReadonlySet<number>,
  limit: number,
) {
  const request = useMemo(
    () => ({ index, query, downloads, limit, token: Symbol() }),
    [index, query, downloads, limit],
  );
  const [finished, setFinished] = useState<{
    token: symbol;
    results: SearchResults<SearchHit>;
  } | null>(null);
  useEffect(() => {
    if (!request.index || !request.query.trim()) {
      return;
    }
    const steps = request.index.searchSteps(request.query, {
      limit: request.limit,
      skip:
        request.downloads.size === 0
          ? undefined
          : (hit) => hit.kind === "song" && request.downloads.has(hit.song.id),
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const advance = () => {
      const deadline = performance.now() + 3;
      do {
        const part = steps.next();
        if (part.done) {
          setFinished({ token: request.token, results: part.value });
          return;
        }
      } while (performance.now() < deadline);
      timer = setTimeout(advance, 0);
    };
    timer = setTimeout(advance, 0);
    return () => clearTimeout(timer);
  }, [request]);
  return finished?.token === request.token ? finished.results : null;
}
