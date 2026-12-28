import * as Effect from "effect/Effect";
import {
  useCallback,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { AppState } from "react-native";

import {
  findListeningHistory,
  hasFindQuery,
  historyWithoutPlays,
  historyWithPlays,
  listeningHistoryReads,
  type ListeningHistoryRead,
  type PlaysEdit,
} from "@wave/core";
import type { ListeningHistoryMonth, ListeningHistoryPage } from "@wave/client/db/listeningHistory";
import { useScreenSight } from "@/lib/screenSight";
import { onLibraryChange } from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";

import { appRuntime } from "./runtime";

const EMPTY: ListeningHistoryPage = { rows: [], next: null, newer: null };
const HEAD_DELAY = 1500;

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
export const readListeningHistoryHead = (): Promise<void> => {
  // Startup's free turn can fall in the background. Opening History also reads this page.
  if (AppState.currentState !== "active") return Promise.resolve();
  return (
    appRuntime
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      .runPromise(LibraryStore.use((store) => store.listeningHistory(undefined, "")))
      .then(keepHead)
  );
};

/** Stop reads synchronously when hidden, including an inactive app whose route still has focus. */
function useHistoryWhileVisible(start: () => () => void) {
  const sight = useScreenSight();
  useEffect(() => {
    let stop: (() => void) | undefined;
    const update = () => {
      if (sight.visible() && AppState.currentState === "active") stop ??= start();
      else {
        stop?.();
        stop = undefined;
      }
    };
    const unwatch = sight.subscribe(update);
    const activity = AppState.addEventListener("change", update);
    update();
    return () => {
      unwatch();
      activity.remove();
      stop?.();
    };
  }, [sight, start]);
}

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
  const [failedQuery, setFailedQuery] = useState<string | null>(null);
  const error = failedQuery === query;
  const whole = useRef(opening);
  const shown = useRef({ query, page: opening });
  const isScrolled = useRef(scrolled);
  useLayoutEffect(() => {
    isScrolled.current = scrolled;
  });
  const request = useRef<(read: ListeningHistoryRead) => void>(() => {});
  const checkProgress = useRef<() => void>(() => {});

  useHistoryWhileVisible(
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
        onError: (failed) => setFailedQuery(failed ? query : null),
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
        else if (kind === "plays") schedule("head", HEAD_DELAY);
      });
      // Progress writes cross the counted threshold before a play ends; they don't publish a plays change.
      let stopProgress: (() => void) | undefined;
      void appRuntime
        .runPromise(
          // oxlint-disable-next-line react/rules-of-hooks -- Effect resolves the store service.
          LibraryStore.use((store) =>
            Effect.sync(() => {
              if (active)
                stopProgress = store.listeningHistoryVersion.subscribe(() => {
                  schedule("head", HEAD_DELAY);
                  checkProgress.current();
                });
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

  const months = useHistoryMonths(checkProgress);
  const page = result.query === query ? result.page : query === "" ? whole.current : EMPTY;
  // While the database searches all history, keep matches from the loaded head in
  // place. Bound the work even after paging back through years of plays.
  const rows = useMemo(
    () =>
      result.query !== query && hasFindQuery(query) && !error
        ? findListeningHistory(result.page.rows.slice(0, HISTORY_KEPT_ROWS), query)
        : page.rows,
    [result, query, error, page.rows],
  );
  return {
    rows,
    // An already empty answer stays in place between keystrokes. Never announce
    // the first empty result before the full search answers.
    noMatches:
      hasFindQuery(query) &&
      hasFindQuery(result.query) &&
      !error &&
      result.page.rows.length === 0 &&
      (result.query !== query || !loading),
    /** The rows changed above those in sight, which stay where they are. */
    keepsPlace: result.query === query && result.keepsPlace,
    /** Plays newer than those shown are still to read, above them. */
    newer: page.newer !== null,
    older: page.next !== null,
    loading: !error && (result.query !== query || loading),
    error,
    months,
    loadMore: useCallback(() => request.current("more"), []),
    loadNewer: useCallback(() => request.current("newer"), []),
    refresh: useCallback(() => request.current("refresh"), []),
  };
};

/** The month index covers all plays, independent of Find's query and the pages loaded. */
function useHistoryMonths(checkProgress: RefObject<() => void>) {
  const [months, setMonths] = useState<readonly ListeningHistoryMonth[]>([]);
  useHistoryWhileVisible(
    useCallback(() => {
      let version = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      let pendingPlay: number | undefined;
      // Undefined while reading, null after a failure. Neither can rule out a removal.
      let latest: Set<number> | undefined | null;
      let unchanged: Set<number> | undefined;
      const readMonths = () => {
        const reading = ++version;
        clearTimeout(timer);
        timer = undefined;
        pendingPlay = undefined;
        latest = undefined;
        unchanged = undefined;
        void appRuntime
          .runPromise(
            // oxlint-disable-next-line react/rules-of-hooks -- Effect resolves the store service.
            LibraryStore.use((store) => store.listeningHistoryMonths),
          )
          .then((result) => {
            if (version !== reading) return;
            latest = new Set(result.map((month) => month.latestPlayId));
            setMonths(result);
            if (pendingPlay !== undefined && !latest.has(pendingPlay)) readMonths();
          })
          .catch(() => {
            // Let the next write retry a failed index read.
            if (version === reading) latest = null;
          });
      };
      // Find can exclude the newest play, and a page around an older play skips head reads.
      // Probe just the newest counted play once per burst, even if Find changes meanwhile.
      checkProgress.current = () => {
        if (timer !== undefined) return;
        timer = setTimeout(() => {
          timer = undefined;
          const reading = version;
          void appRuntime
            .runPromise(
              // oxlint-disable-next-line react/rules-of-hooks -- Effect resolves the store service.
              LibraryStore.use((store) => store.latestListeningHistory),
            )
            .then((play) => {
              if (version !== reading || !play) return;
              if (latest === undefined) pendingPlay = play.id;
              else if (!latest?.has(play.id)) readMonths();
            })
            .catch(() => {});
        }, HEAD_DELAY);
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
        clearTimeout(timer);
        checkProgress.current = () => {};
        stop();
      };
    }, [checkProgress]),
  );
  return months;
}
