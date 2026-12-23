/** Where a page of history goes on: a play's start and id, which orders plays with tied times. */
export interface ListeningHistoryCursor {
  readonly startedAt: number;
  readonly id: number;
}

/** A page of history as a screen holds it, newest first. */
export interface ListeningHistoryPageOf<Row> {
  readonly rows: readonly Row[];
  /** Where older plays go on, or null at the first play. */
  readonly next: ListeningHistoryCursor | null;
  /** Where newer plays go on, for a page opened at a moment; null when it reaches the newest play. */
  readonly newer: ListeningHistoryCursor | null;
}

/** Whether [a] comes before [b] in the history: it started earlier, or its id is lower. */
const older = (a: ListeningHistoryCursor, b: ListeningHistoryCursor): boolean =>
  a.startedAt < b.startedAt || (a.startedAt === b.startedAt && a.id < b.id);

/** [page] without the plays [ids]: the same page when it shows none of them. */
export const historyWithoutPlays = <Row extends ListeningHistoryCursor>(
  page: ListeningHistoryPageOf<Row>,
  ids: ReadonlySet<number>,
): ListeningHistoryPageOf<Row> => {
  const rows = page.rows.filter((row) => !ids.has(row.id));
  return rows.length === page.rows.length ? page : { ...page, rows };
};

/**
 * [page] with [plays] in their places. A play past either end of what was read stays out: its
 * own page brings it.
 */
export const historyWithPlays = <Row extends ListeningHistoryCursor>(
  page: ListeningHistoryPageOf<Row>,
  plays: readonly Row[],
): ListeningHistoryPageOf<Row> => {
  const shown = new Set(page.rows.map(({ id }) => id));
  const back = plays.filter(
    (play) =>
      !shown.has(play.id) &&
      (page.next === null || !older(play, page.next)) &&
      (page.newer === null || !older(page.newer, play)),
  );
  return back.length === 0
    ? page
    : { ...page, rows: [...page.rows, ...back].sort((a, b) => (older(a, b) ? 1 : -1)) };
};

/** The cursor a read older than starts at [play] itself: ids are integers, so none sits between. */
export const startingAt = (play: ListeningHistoryCursor): ListeningHistoryCursor => ({
  startedAt: play.startedAt,
  id: play.id + 1,
});

/**
 * The next page (`more`), the one above a moment's (`newer`), the newest one
 * again (`head`), or every page shown (`refresh`).
 */
export type ListeningHistoryRead = "more" | "newer" | "head" | "refresh";

/** A page older than a cursor (the newest without one), newer than one, or around a play. */
export type ListeningHistoryFrom =
  | { readonly before: ListeningHistoryCursor | undefined }
  | { readonly after: ListeningHistoryCursor }
  | { readonly around: number };

export interface ListeningHistoryReads {
  /** Reads now, or once the read going on ends. */
  readonly request: (read: ListeningHistoryRead) => void;
  /** Reads after `delay` ms, folded with the other reads scheduled meanwhile. */
  readonly schedule: (read: ListeningHistoryRead, delay: number) => void;
  /** Takes the plays [ids], removed from the history, out of the rows shown, and reads nothing for it. */
  readonly remove: (ids: readonly number[]) => void;
  /** Puts the plays [ids] back in their places (Undo), reading them alone. */
  readonly restore: (ids: readonly number[]) => void;
  /** Drops what's scheduled; reads going on no longer report. */
  readonly stop: () => void;
}

/** With fewer rows than this left by a removal, the next page is read: the list may not ask again. */
const FEW_ROWS = 20;

/**
 * History's page reads, one at a time, starting from the [initial] pages
 * shown: a head read merges the newest page into them, `more` appends the
 * next one, `refresh` reads again as many rows as are shown. Opened at the
 * play [around] (Go to This Moment), the first refresh reads the plays around
 * it; until `newer` pages reach the newest play, a head read has nothing to
 * join and a refresh reads from the top row shown. Plays removed and brought back change the
 * rows shown in place ([readPlays] reads those that came back), however many were loaded.
 */
export const listeningHistoryReads = <Row extends ListeningHistoryCursor>({
  initial,
  around,
  readPage,
  readPlays,
  onPage,
  onLoading,
  onError,
}: {
  readonly initial: ListeningHistoryPageOf<Row>;
  readonly around?: number | undefined;
  readonly readPage: (from: ListeningHistoryFrom) => Promise<ListeningHistoryPageOf<Row>>;
  /**
   * The plays [ids] the history lists, in any order. A client that removes no plays itself leaves
   * it out: `restore` then reads the rows shown again.
   */
  readonly readPlays?: (ids: readonly number[]) => Promise<readonly Row[]>;
  /** [edited]: rows shown may have left or come back, rather than a page or a new play joining. */
  readonly onPage: (page: ListeningHistoryPageOf<Row>, edited: boolean) => void;
  readonly onLoading: (loading: boolean) => void;
  readonly onError: (error: boolean) => void;
}): ListeningHistoryReads => {
  let shown = initial;
  let active = true;
  let busy = false;
  let pending: ListeningHistoryRead | null = null;
  /** A page asked for during another read: the list's end won't ask again. */
  let more = false;
  /** The same for the page above a moment's, which the list's start asks for. */
  let newer = false;
  /** Plays removed while a read goes on, which may still hold them. */
  const removedMeanwhile = new Set<number>();
  /** Plays to put back once the read going on ends. */
  let restoring: readonly number[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  const show = (page: ListeningHistoryPageOf<Row>, edited: boolean): void => {
    shown = historyWithoutPlays(page, removedMeanwhile);
    onPage(shown, edited);
  };
  /**
   * What was asked for during the read that just ended, and, if it was a page ([paged]), what is
   * scheduled too. Plays put back leave that to its time.
   */
  const readWaiting = (paged: boolean): void => {
    if (restoring.length > 0) void bringBack();
    else if (more) {
      more = false;
      void run("more");
    } else if (newer) {
      newer = false;
      void run("newer");
    } else if (pending !== null && (paged || timer === undefined)) {
      const next = pending;
      pending = null;
      clearTimeout(timer);
      timer = undefined;
      void run(next);
    }
  };
  const bringBack = async (): Promise<void> => {
    const ids = restoring;
    restoring = [];
    if (readPlays === undefined) return run("refresh");
    busy = true;
    removedMeanwhile.clear();
    try {
      const plays = await readPlays(ids);
      if (active) show(historyWithPlays(shown, plays), true);
    } catch {
      if (active) onError(true);
    } finally {
      busy = false;
      if (active) readWaiting(false);
    }
  };
  const run = async (read: ListeningHistoryRead): Promise<void> => {
    if (!active) return;
    if (busy) {
      if (read === "more") more = true;
      else if (read === "newer") newer = true;
      else pending = pending === "refresh" ? pending : read;
      return;
    }
    const previous = shown;
    const top = previous.rows[0];
    let from: ListeningHistoryFrom;
    if (read === "more") {
      if (previous.next === null) return;
      from = { before: previous.next };
    } else if (read === "newer") {
      if (previous.newer === null) return;
      from = { after: previous.newer };
    } else if (previous.newer !== null) {
      // Below the newest play: no head to join, and a refresh keeps the rows from where the
      // list starts, whose play may have been removed (and come back by Undo).
      if (read === "head") return;
      from = { before: startingAt(previous.newer) };
    } else
      from =
        read === "refresh" && top === undefined && around !== undefined
          ? { around }
          : { before: undefined };
    busy = true;
    removedMeanwhile.clear();
    onLoading(true);
    onError(false);
    try {
      let result = await readPage(from);
      if (read === "refresh" && (top !== undefined || previous.newer !== null)) {
        // Yield between pages when a Library edit revalidates a long, already opened list.
        while (result.next !== null && result.rows.length < previous.rows.length) {
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (!active) return;
          const next = await readPage({ before: result.next });
          result = { rows: [...result.rows, ...next.rows], next: next.next, newer: result.newer };
        }
        result = { ...result, newer: previous.newer };
      } else if (
        read === "more" ||
        read === "newer" ||
        result.rows.some((row) => previous.rows.some((old) => old.id === row.id))
      ) {
        // Keep the previous boundary and overlapping head rows: inserting a new play cannot leave a gap.
        const byId = new Map(previous.rows.map((row) => [row.id, row]));
        for (const row of result.rows) byId.set(row.id, row);
        result = {
          rows: [...byId.values()].sort((a, b) => b.startedAt - a.startedAt || b.id - a.id),
          next: read === "more" ? result.next : previous.next,
          newer: read === "newer" ? result.newer : previous.newer,
        };
      }
      if (active) show(result, read === "refresh");
    } catch {
      if (active) onError(true);
    } finally {
      busy = false;
      if (active) {
        onLoading(false);
        readWaiting(true);
      }
    }
  };
  return {
    request: (read) => void run(read),
    schedule: (read, delay) => {
      pending = pending === "refresh" ? pending : read;
      if (timer !== undefined) return;
      timer = setTimeout(() => {
        timer = undefined;
        const next = pending;
        pending = null;
        if (next !== null) void run(next);
      }, delay);
    },
    remove: (ids) => {
      if (!active) return;
      const gone = new Set(ids);
      restoring = restoring.filter((id) => !gone.has(id));
      if (busy) for (const id of ids) removedMeanwhile.add(id);
      const left = historyWithoutPlays(shown, gone);
      if (left === shown) return;
      show(left, true);
      if (left.rows.length < FEW_ROWS) void run(left.next !== null ? "more" : "newer");
    },
    restore: (ids) => {
      if (!active || ids.length === 0) return;
      for (const id of ids) removedMeanwhile.delete(id);
      restoring = [...restoring, ...ids];
      if (!busy) void bringBack();
    },
    stop: () => {
      active = false;
      clearTimeout(timer);
    },
  };
};
