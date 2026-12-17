import { useEffect, useMemo, useState } from "react";
import type { SearchIndex, SearchResults } from "@wave/core";
import { whenFree } from "@/lib/backgroundWork";
import type { SearchHit } from "./searchIndex";

/**
 * How long a keystroke's own render may search before the rest goes to free turns. With the
 * lookup (#2248) most keystrokes finish well inside it; a broad first letter that doesn't shows
 * complete a frame or two later instead of holding the keystroke's frame
 * (docs/performance/2248-indexed-search.md › Render budget).
 */
const RENDER_BUDGET_MS = 4;
/** How long each free turn after that may search. */
const SLICE_MS = 6;

type Steps = Generator<void, SearchResults<SearchHit>>;

/** Runs [steps] for at least one step and then while [budgetMs] lasts; returns the last step. */
const stepWithin = (
  steps: Steps,
  budgetMs: number,
): IteratorResult<void, SearchResults<SearchHit>> => {
  const deadline = performance.now() + budgetMs;
  let step = steps.next();
  while (!step.done && performance.now() < deadline) step = steps.next();
  return step;
};

/**
 * The index's ranking for [query]. Core's catalog looks a query up by its first
 * letters (#2248), so a keystroke's whole ranking usually fits the render's
 * budget and shows with it; one that doesn't goes on in free turns.
 * A later keystroke, download or Library snapshot cancels the unfinished query.
 * A partial ranking must never drive a tap or seed Core's prefix cache.
 */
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
    return { steps, first: stepWithin(steps, RENDER_BUDGET_MS), token: Symbol() };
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
      const part = stepWithin(steps, SLICE_MS);
      if (part.done) setFinished({ token: request.token, results: part.value });
      else cancel = whenFree(advance, "Local Search");
    };
    cancel = whenFree(advance, "Local Search");
    return () => cancel();
  }, [request]);
  if (!request) return null;
  if (request.first.done) return request.first.value;
  return finished?.token === request.token ? finished.results : null;
}
