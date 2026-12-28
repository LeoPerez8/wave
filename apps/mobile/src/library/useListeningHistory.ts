import { useFocusEffect } from "expo-router";
import * as Effect from "effect/Effect";
import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

import {
  findListeningHistory,
  historyMonthOf,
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
  const whole = useRef(opening);
  const shown = useRef({ query, page: opening });
  const isScrolled = useRef(scrolled);
  useLayoutEffect(() => {
    isScrolled.current = scrolled;
  });
  const request = useRef<(read: ListeningHistoryRead) => void>(() => {});
  const checkMonth = useRef<(start: number) => void>(() => {});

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
          const first = result.rows[0];
          if (first) checkMonth.current(historyMonthOf(first.startedAt).start);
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
      const edit = ({ removed, plays }: PlaysEdit) => {
        if (!removed) {
          reads.restore(plays);
          return;
        }
        const gone = new Set(plays);
        whole.current = historyWithoutPlays(whole.current, gone);
        keptHead = historyWithoutPlays(keptHead, gone);
        reads.remove(plays);
      };
      const stop = onLibraryChange(({ kind, burst, edited }) => {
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

  const months = useHistoryMonths(checkMonth);
  const page = result.query === query ? result.page : query === "" ? whole.current : EMPTY;
  return {
    rows: page.rows,
    /** The rows changed above those in sight, which stay where they are. */
    keepsPlace: result.query === query && result.keepsPlace,
    /** Plays newer than those shown are still to read, above them. */
    newer: page.newer !== null,
    older: page.next !== null,
    loading: result.query !== query || loading,
    error,
    months,
    loadMore: useCallback(() => request.current("more"), []),
    loadNewer: useCallback(() => request.current("newer"), []),
    refresh: useCallback(() => request.current("refresh"), []),
  };
};

/** The month index covers all plays, independent of Find's query and the pages loaded. */
function useHistoryMonths(checkMonth: RefObject<(start: number) => void>) {
  const [months, setMonths] = useState<readonly ListeningHistoryMonth[]>([]);
  useFocusEffect(
    useCallback(() => {
      let version = 0;
      let starts: Set<number> | undefined;
      let pendingStart: number | undefined;
      let latest: Set<number> | undefined;
      let unchanged: Set<number> | undefined;
      const readMonths = () => {
        const reading = ++version;
        starts = undefined;
        pendingStart = undefined;
        latest = undefined;
        unchanged = undefined;
        void appRuntime
          .runPromise(
            // oxlint-disable-next-line react/rules-of-hooks -- Effect resolves the store service.
            LibraryStore.use((store) => store.listeningHistoryMonths),
          )
          .then((result) => {
            if (version !== reading) return;
            starts = new Set(result.map((month) => month.start));
            latest = new Set(result.map((month) => month.latestPlayId));
            setMonths(result);
            if (pendingStart !== undefined && !starts.has(pendingStart)) readMonths();
          })
          .catch(() => {
            // Let the next page retry a failed index read.
            if (version === reading) starts = new Set();
          });
      };
      // A progress write can put a new month at the head before a plays change arrives.
      // Check fresh pages only, never the cached rows shown while a route opens.
      checkMonth.current = (start) => {
        if (!starts) pendingStart = start;
        else if (!starts.has(start)) readMonths();
      };
      readMonths();
      const stop = onLibraryChange(({ kind, edited }) => {
        if (kind !== "plays") return;
        if (edited !== undefined && edited !== "any") {
          const { removed, plays } = edited;
          // Only skip Undo's read when this index saw the removal and it changed no month.
          // The toast can outlive the route that offered it.
          const index = latest;
          if (removed && index && !plays.some((id) => index.has(id))) {
            unchanged = new Set(plays);
            return;
          }
          if (!removed && plays.every((id) => unchanged?.has(id))) {
            unchanged = undefined;
            return;
          }
        }
        readMonths();
      });
      return () => {
        version++;
        checkMonth.current = () => {};
        stop();
      };
    }, [checkMonth]),
  );
  return months;
}
