import * as Effect from "effect/Effect";
import { useEffect, useSyncExternalStore } from "react";

import { LibraryStore } from "@/library/LibraryStore";

import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { showUndoToast } from "@/overlay/undoToast";
import { makeExternalStore } from "@wave/client/externalStore";

/** The recent searches, newest first; null until read from the store. */
const recent = makeExternalStore<readonly string[] | null>(null);

const run = (effect: Effect.Effect<readonly string[], unknown, LibraryStore>): void => {
  void appRuntime
    .runPromise(effect)
    .then(recent.set)
    .catch(() => {
      // Recent searches are a convenience; a failed write keeps the list on screen as it was.
    });
};

// oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
const load = (): void => run(LibraryStore.use((store) => store.listRecentSearches));

/** Keeps a search (on submit, or when a result is opened). */
export const rememberSearch = (query: string): void =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  run(LibraryStore.use((store) => store.rememberSearch(query)));

/** Clears the recent searches, and says so on a toast whose Undo puts them back. */
export const clearRecentSearches = async (): Promise<void> => {
  recent.set([]);
  try {
    const cleared = await appRuntime.runPromise(
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      LibraryStore.use((store) => store.clearRecentSearches),
    );
    if (cleared.length === 0) return;
    void showUndoToast(currentLocalisation().strings.playbackText.recentSearchesCleared, () =>
      run(LibraryStore.use((store) => store.restoreRecentSearches(cleared))),
    );
  } catch {
    // They weren't cleared: the list shows them again.
    load();
  }
};

/** The recent searches, newest first (empty until they've been read). */
export const useRecentSearches = (): readonly string[] => {
  const list = useSyncExternalStore(recent.subscribe, recent.get);
  useEffect(() => {
    if (recent.get() === null) load();
  }, []);
  return list ?? NONE;
};

const NONE: readonly string[] = [];
