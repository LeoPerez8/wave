import type { OpenedResult } from "@wave/core";
import type { RecentSearch } from "@wave/client/db/recentSearches";
import { makeExternalStore } from "@wave/client/externalStore";
import * as Effect from "effect/Effect";
import { useEffect, useSyncExternalStore } from "react";

import { LibraryStore, type LibraryStoreError } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { showUndoToast } from "@/overlay/undoToast";

/** The recent searches, newest first; null until read from the store. */
const recent = makeExternalStore<readonly RecentSearch[] | null>(null);

/** The last read or write started: an earlier one's answer never replaces a later one's. */
let latest = 0;

const run = (
  use: (
    store: LibraryStore["Service"],
  ) => Effect.Effect<readonly RecentSearch[], LibraryStoreError>,
): Promise<void> => {
  const current = ++latest;
  return (
    appRuntime
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      .runPromise(LibraryStore.use(use))
      .then((list) => {
        if (current === latest) recent.set(list);
      })
  );
};

/** Recent searches are a convenience: a failed write leaves the list on screen as it was. */
const quietly = (work: Promise<void>): void => void work.catch(() => {});

const load = (): void => {
  void run((store) => store.listRecentSearches).catch(() => {
    // A failed first read still gives Search its empty state. Keep any newer answer.
    recent.update((list) => list ?? []);
  });
};

/** Keeps a text searched: submitted, or typed for a result that isn't kept itself. */
export const rememberSearch = (query: string): void =>
  quietly(run((store) => store.rememberSearch(query)));

/** Keeps an artist, album or song opened from the results, in place of the text typed for it. */
export const rememberOpened = (result: OpenedResult): void =>
  quietly(run((store) => store.rememberOpened(result)));

/** Takes one row off the list at once, with no toast. */
export const removeRecentSearch = (entry: RecentSearch): void => {
  recent.update((list) => list?.filter((other) => other !== entry) ?? null);
  // Not taken off after all: the list shows it again.
  void run((store) => store.removeRecentSearch(entry)).catch(load);
};

/** Clears the recent searches, and says so on a toast whose Undo puts them back. */
export const clearRecentSearches = async (): Promise<void> => {
  latest++;
  recent.set([]);
  try {
    const cleared = await appRuntime.runPromise(
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      LibraryStore.use((store) => store.clearRecentSearches),
    );
    if (cleared.length === 0) return;
    void showUndoToast(currentLocalisation().strings.playbackText.recentSearchesCleared, () =>
      quietly(run((store) => store.restoreRecentSearches(cleared))),
    );
  } catch {
    // They weren't cleared: the list shows them again.
    load();
  }
};

/** The recent searches, newest first (null until they've been read). */
export const useRecentSearches = (): readonly RecentSearch[] | null => {
  const list = useSyncExternalStore(recent.subscribe, recent.get);
  useEffect(() => {
    if (recent.get() === null) load();
  }, []);
  return list;
};
