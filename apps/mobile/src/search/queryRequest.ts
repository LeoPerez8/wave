import { TAB_PATH, tabOfPath } from "@wave/core";
import { useEffect } from "react";

import { currentPath } from "@/library/routes";
import { router } from "@/lib/timingRouter";
import { leaveNowPlayingFor } from "@/nowPlaying/leaveNowPlaying";

/**
 * Search opened with a query from elsewhere (an unavailable playlist entry's
 * Search, Recognize's Search in Wave). The query waits for the screen when
 * opening Search is what brings it up, and reaches it straight away when it's
 * already mounted (a kept tab). Opened from a page over the tabs, Search is a
 * new screen over that page, so Back returns to it, and that one takes the query.
 */

/** A query no screen has taken yet, or null. */
let pending: string | null = null;
const listeners = new Set<(query: string) => void>();

/** Opens the Search tab searching for [query]. */
export function openSearch(query: string): void {
  if (listeners.size === 0 || tabOfPath(currentPath()) === null) pending = query;
  else {
    pending = null;
    for (const listener of listeners) listener(query);
  }
  leaveNowPlayingFor(() => router.navigate(TAB_PATH.search));
}

/** Calls [onQuery] with each query Search is opened with, a pending one first. */
export function useSearchRequests(onQuery: (query: string) => void): void {
  useEffect(() => {
    const taken = pending;
    pending = null;
    if (taken !== null) onQuery(taken);
    listeners.add(onQuery);
    return () => {
      listeners.delete(onQuery);
    };
  }, [onQuery]);
}
