import { useFocusEffect } from "expo-router";
import * as Effect from "effect/Effect";
import { useCallback, useLayoutEffect, useRef, useState } from "react";

import {
  findListeningHistory,
  historyWithoutPlays,
  historyWithPlays,
  listeningHistoryReads,
  type ListeningHistoryRead,
  type PlaysEdit,
} from "@wave/core";
import type { ListeningHistoryMonth, ListeningHistoryPage } from "@wave/client/db/listeningHistory";
import { onLibraryChange } from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";

import { appRuntime } from "./runtime";

const EMPTY: ListeningHistoryPage = { rows: [], next: null, newer: null };

/** At most this many plays of the history's head are kept for its next opening. */
const HISTORY_KEPT_ROWS = 100;

/**
 * The whole history's head as last read, kept for the session so Settings ›
 * History opens on it (#1352) and reads again in place; `readyScreens.ts`
 * reads it at startup. Only a head page (nothing newer) of at most
 * `HISTORY_KEPT_ROWS` plays is kept.
 */
let keptHead: ListeningHistoryPage = EMPTY;

const keepHead = (page: ListeningHistoryPage): void => {
  if (page.newer === null && page.rows.length <= HISTORY_KEPT_ROWS) keptHead = page;
};

/** Reads the history's newest page into what its next opening draws. */
export const readListeningHistoryHead = (): Promise<void> =>
  appRuntime
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    .runPromise(LibraryStore.use((store) => store.listeningHistory(undefined, "")))
    .then(keepHead);

/**
 * Pages history only while shown. Play progress refreshes its head; plays removed or brought back
 * here leave and return to the loaded rows alone, and Library edits, or removals the Wave account
 * brought, read those rows again. Opened at the play [around] (Go to This Moment), the full history
 * starts with the plays around it; a search starts at the newest. [scrolled]: whether the first
 * row is scrolled out of sight, so an edit above keeps the rows in sight where they are.
 */
export const useListeningHistory = (
  query = "",
  around?: number,
  scrolled: () => boolean = () => false,
) => {
  // Opened on the newest plays, it starts from the head kept for the session.
  const opening = query === "" && around === undefined ? keptHead : EMPTY;
  const [result, setResult] = useState({ query, page: opening, keepsPlace: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [months, setMonths] = useState<readonly ListeningHistoryMonth[]>([]);
  const monthsRef = useRef(months);
  const latestRemoved = useRef(new Set<number>());
  const monthReadVersion = useRef(0);
  const monthIndexLoaded = useRef(false);
  const whole = useRef(opening);
  const shown = useRef({ query, page: opening });
  const isScrolled = useRef(scrolled);
  useLayoutEffect(() => {
    isScrolled.current = scrolled;
  });
  const request = useRef<(read: ListeningHistoryRead) => void>(() => {});

  useFocusEffect(
    useCallback(() => {
      let active = true;
      const reads = listeningHistoryReads({
        initial:
          shown.current.query === query ? shown.current.page : query === "" ? whole.current : EMPTY,
        around: query === "" ? around : undefined,
        readPage: (from) =>
          appRuntime.runPromise(
            // oxlint-disable-next-line react/rules-of-hooks -- Effect resolves the store service.
            LibraryStore.use((store) =>
              "around" in from
                ? store.listeningHistoryAround(from.around)
                : "after" in from
                  ? store.newerListeningHistory(from.after)
                  : store.listeningHistory(from.before, query),
            ),
          ),
        readPlays: async (ids) => {
          const plays = await appRuntime.runPromise(
            // oxlint-disable-next-line react/rules-of-hooks -- Effect resolves the store service.
            LibraryStore.use((store) => store.listeningHistoryPlays(ids)),
          );
          // The whole history a search returns to has them back too.
          if (active && query !== "") whole.current = historyWithPlays(whole.current, plays);
          return findListeningHistory(plays, query);
        },
        onPage: (result, edited) => {
          shown.current = { query, page: result };
          if (query === "") {
            whole.current = result;
            if (around === undefined) keepHead(result);
          }
          setResult({ query, page: result, keepsPlace: edited && isScrolled.current() });
        },
        onLoading: setLoading,
        onError: setError,
      });
      const { schedule } = reads;
      request.current = reads.request;
      reads.request("refresh");
      const readMonths = () => {
        const version = ++monthReadVersion.current;
        void appRuntime
          .runPromise(
            // oxlint-disable-next-line react/rules-of-hooks -- Effect resolves the store service.
            LibraryStore.use((store) => store.listeningHistoryMonths),
          )
          .then((result) => {
            if (active && version === monthReadVersion.current) {
              monthIndexLoaded.current = true;
              monthsRef.current = result;
              setMonths(result);
            }
          })
          .catch(() => {});
      };
      readMonths();
      const edit = ({ removed, plays }: PlaysEdit) => {
        if (!removed) {
          const affectsMonths = plays.some((id) => latestRemoved.current.delete(id));
          reads.restore(plays);
          if (affectsMonths || !monthIndexLoaded.current) readMonths();
          return;
        }
        for (const id of plays)
          if (monthsRef.current.some((month) => month.latestPlayId === id))
            latestRemoved.current.add(id);
        if (!monthIndexLoaded.current || plays.some((id) => latestRemoved.current.has(id)))
          readMonths();
        const gone = new Set(plays);
        whole.current = historyWithoutPlays(whole.current, gone);
        keptHead = historyWithoutPlays(keptHead, gone);
        reads.remove(plays);
      };
      const stop = onLibraryChange(({ kind, burst, edited }) => {
        if (kind === "plays" && (edited === undefined || edited === "any")) readMonths();
        if (edited !== undefined && edited !== "any") edit(edited);
        else if (kind === "tracks") schedule("refresh", 0);
        // Not a burst: a loaded row may have left, come back or changed (the Wave account removed
        // plays, a song's video was found). Read at once, not with the head read the write itself scheduled.
        else if (kind === "plays" && burst !== true) reads.request("refresh");
        else if (kind === "plays") schedule("head", 1500);
      });
      // Progress writes cross the counted threshold before a play ends; they don't publish a plays change.
      let stopProgress: (() => void) | undefined;
      void appRuntime
        .runPromise(
          // oxlint-disable-next-line react/rules-of-hooks -- Effect resolves the store service.
          LibraryStore.use((store) =>
            Effect.sync(() => {
              if (active)
                stopProgress = store.listeningHistoryVersion.subscribe(() =>
                  schedule("head", 1500),
                );
            }),
          ),
        )
        .catch(() => {});
      return () => {
        active = false;
        stop();
        stopProgress?.();
        reads.stop();
        request.current = () => {};
      };
    }, [query, around]),
  );

  const page = result.query === query ? result.page : query === "" ? whole.current : EMPTY;
  return {
    rows: page.rows,
    /** The rows changed above those in sight, which stay where they are. */
    keepsPlace: result.query === query && result.keepsPlace,
    /** Plays newer than those shown are still to read, above them. */
    newer: page.newer !== null,
    loading: result.query !== query || loading,
    error,
    months,
    loadMore: useCallback(() => request.current("more"), []),
    loadNewer: useCallback(() => request.current("newer"), []),
    refresh: useCallback(() => request.current("refresh"), []),
  };
};
