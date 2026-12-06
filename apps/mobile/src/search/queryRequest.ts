import { TAB_PATH, type YtPick } from "@wave/core";
import { router } from "@/lib/timingRouter";
import { useEffect } from "react";

/**
 * Search opened with a query from elsewhere (an unavailable playlist entry's
 * Search, Recognize's Search in Wave). The query waits for the screen when opening
 * Search is what brings it up, and reaches it straight away when it's already
 * mounted (a kept tab).
 */

/** A query Search is opened with, and the Library | Online segment to show it on (none: as typed). */
export interface SearchRequest {
  readonly query: string;
  readonly tab: YtPick | null;
}

/** A request no screen has taken yet, or null. */
let pending: SearchRequest | null = null;
const listeners = new Set<(request: SearchRequest) => void>();

/** The Library | Online segment Search last showed results on, while this run of Wave lasts. */
let lastTab: YtPick | null = null;

/** Notes the segment Search shows a query's results on (`lastSearchTab`). */
export const noteSearchTab = (tab: YtPick): void => {
  lastTab = tab;
};

/** The segment Search last showed results on; null before it has shown any. */
export const lastSearchTab = (): YtPick | null => lastTab;

/** Opens the Search tab searching for [query], on [tab] when given. */
export function openSearch(query: string, tab: YtPick | null = null): void {
  const request = { query, tab };
  if (listeners.size === 0) pending = request;
  else {
    pending = null;
    for (const listener of listeners) listener(request);
  }
  router.navigate(TAB_PATH.search);
}

/** Calls [onRequest] with each request Search is opened with, a pending one first. */
export function useSearchRequests(onRequest: (request: SearchRequest) => void): void {
  useEffect(() => {
    const taken = pending;
    pending = null;
    if (taken !== null) onRequest(taken);
    listeners.add(onRequest);
    return () => {
      listeners.delete(onRequest);
    };
  }, [onRequest]);
}
