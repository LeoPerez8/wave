/**
 * A long list read a page at a time (Library › Songs, #310): the list's order
 * is known as keys (Track ids), and only the rows near the screen are read. Rows
 * are filed by key, never by position, so a new order (a scan, a deletion,
 * another sort) can't show a row twice or skip one: each place shows its own
 * key's row, or a placeholder while it loads.
 *
 * A row read stays while its key is in the list. The phone may still show a
 * place the list has left, or report it late, and dropping its rows blanked
 * songs already on screen (#3358).
 */

/** How much of the list is read around the rows on screen. */
export interface PagedRowsLimits {
  /** Rows one read asks for. */
  readonly pageSize: number;
  /** Pages read past the rows on screen, each way, so a scroll finds them ready. */
  readonly ahead: number;
}

/**
 * Pages of 50 rows (a screen and a half of the S24+'s Songs list), and one more read each way.
 */
export const PAGED_ROWS_LIMITS: PagedRowsLimits = { pageSize: 50, ahead: 1 };

/** What a paged list did, for a perf build's counters. */
export interface PagedRowsStats {
  /** Reads asked for. */
  readonly reads: number;
  /** Rows those reads returned. */
  readonly rowsRead: number;
  /** Rows a read returned after a newer order came in (shown, then read again). */
  readonly staleRows: number;
  /** Rows held now. */
  readonly held: number;
}

export interface PagedRows<K, R> {
  /**
   * The list's keys, in order (each new read of it). Rows already read keep
   * showing in their keys' new places, and those near the screen are read again,
   * except [known]: rows read along with this order (a genre's first page, #601).
   * The rows that were on screen stay held by key until the order after this one.
   */
  readonly setOrder: (keys: readonly K[], known?: readonly R[]) => void;
  /** Rows [start, end) of the list are on screen. */
  readonly view: (start: number, end: number) => void;
  /**
   * Reads the rows round [index], where the list is about to go, and calls [ready] once they
   * are held or can't be read: at once when they are held already. A newer place replaces it.
   */
  readonly prepare: (index: number, ready: () => void) => void;
  /**
   * As `prepare`, for a place in [next], the keys the list is about to have (a query's results, or
   * the whole list again). Each call is answered, whatever comes after it.
   */
  readonly prepareOrder: (next: readonly K[], index: number, ready: () => void) => void;
  /** The row at [index], or undefined while it loads. */
  readonly row: (index: number) => R | undefined;
  /** The row of [key], or undefined while it isn't held (not read yet). */
  readonly rowOf: (key: K) => R | undefined;
  /** Snapshot for external-store readers. Changes even when nobody is listening yet. */
  readonly revision: () => number;
  /** Calls [listener] whenever rows arrive; returns how to stop. */
  readonly subscribe: (listener: () => void) => () => void;
  readonly stats: () => PagedRowsStats;
}

/** A key's row, and which order it was read for. */
interface Held<R> {
  /** Undefined when the read no longer found the key (it left the Library). */
  readonly row: R | undefined;
  readonly order: number;
}

/** Rows still to come, and what to do then. */
interface Waiting<K> {
  readonly keys: readonly K[];
  readonly ready: () => void;
}

/**
 * A list read in pages. [read] reads the rows of [keys] (any order; keys it
 * can't find left out) and calls `settle` with them, or with null when the
 * read failed; [keyOf] tells a row's key.
 */
export const createPagedRows = <K, R>(options: {
  readonly read: (keys: readonly K[], settle: (rows: readonly R[] | null) => void) => void;
  readonly keyOf: (row: R) => K;
  readonly limits?: PagedRowsLimits;
}): PagedRows<K, R> => {
  const { read, keyOf } = options;
  const { pageSize, ahead } = options.limits ?? PAGED_ROWS_LIMITS;
  let keys: readonly K[] = [];
  /** Bumped by each new order: rows read for an older one are read again. */
  let order = 0;
  const held = new Map<K, Held<R>>();
  /** What was on screen as this order came: a list may fade it out before it shows the new one. */
  let leaving: readonly K[] = [];
  /** The keys being read, with the order each read was asked for. */
  const reading = new Map<K, number>();
  // Until the list says what it shows, the top of it.
  let view = { start: 0, end: pageSize };
  /** Pages already held or requested for this order. */
  let requested: { first: number; last: number } | undefined;
  /** The place the list is about to go to: its rows still to come, and what to do then. */
  let going: Waiting<K> | undefined;
  /** The orders about to come, each waiting for the rows it starts with. */
  let coming: readonly Waiting<K>[] = [];
  const listeners = new Set<() => void>();
  let revision = 0;
  const notify = () => {
    revision++;
    for (const listener of listeners) listener();
  };
  const counts = { reads: 0, rowsRead: 0, staleRows: 0 };

  const pageOf = (index: number): number => Math.floor(index / pageSize);
  /** The pages a list of [length] has round the rows [start, end). */
  const pagesRound = ({ start, end }: { start: number; end: number }, length = keys.length) => {
    const first = Math.max(0, pageOf(start) - ahead);
    const lastPage = pageOf(Math.max(0, length - 1));
    const last = Math.min(lastPage, pageOf(Math.max(start, end - 1)) + ahead);
    return { first, last };
  };

  const settled =
    (asked: readonly K[], askedOrder: number) =>
    (rows: readonly R[] | null): void => {
      for (const key of asked) if (reading.get(key) === askedOrder) reading.delete(key);
      if (rows !== null) {
        counts.rowsRead += rows.length;
        if (askedOrder !== order) counts.staleRows += rows.length;
        const found = new Map<K, R>();
        for (const row of rows) found.set(keyOf(row), row);
        for (const key of asked) {
          // A newer order's read already answered for it.
          if ((held.get(key)?.order ?? -1) > askedOrder) continue;
          held.set(key, { row: found.get(key), order: askedOrder });
        }
      } else if (askedOrder === order) {
        requested = undefined;
      }
      arrive();
      // A failed read isn't asked again from here (it would fail again at once): the list's next move asks it.
      notify();
    };

  const isRead = (waiting: Waiting<K>): boolean => !waiting.keys.some((key) => reading.has(key));

  /** Goes to the places waited for, once none of their rows is being read. */
  const arrive = (): void => {
    const read = coming.filter(isRead);
    coming = coming.filter((waiting) => !read.includes(waiting));
    if (going !== undefined && isRead(going)) {
      read.push(going);
      going = undefined;
    }
    for (const { ready } of read) ready();
  };

  /** Those of [asked] that aren't read for this order nor being read. */
  const unread = (asked: readonly K[]): readonly K[] =>
    asked.filter((key) => held.get(key)?.order !== order && reading.get(key) !== order);

  const ask = (wanted: readonly K[]): void => {
    if (wanted.length === 0) return;
    for (const key of wanted) reading.set(key, order);
    counts.reads += 1;
    read(wanted, settled(wanted, order));
  };

  /** Reads what is missing of [order] round [index]; gives what to wait for. */
  const readRound = (
    order: readonly K[],
    index: number,
    missing: (keys: readonly K[]) => readonly K[],
  ): readonly K[] => {
    const { first, last } = pagesRound({ start: index, end: index + 1 }, order.length);
    const near = order.slice(first * pageSize, (last + 1) * pageSize);
    ask(missing(near));
    return near.filter((key) => !held.has(key));
  };

  /** Reads the pages near the screen. */
  const load = (): void => {
    if (keys.length === 0) return;
    const pages = pagesRound(view);
    if (requested?.first === pages.first && requested.last === pages.last) return;
    // Mark before asking: even a synchronous failure must allow the next view to retry.
    requested = pages;
    for (let page = pages.first; page <= pages.last; page++)
      ask(unread(keys.slice(page * pageSize, (page + 1) * pageSize)));
  };

  /** Lets go of the rows of keys no longer in the list. */
  const drop = (): void => {
    if (held.size === 0) return;
    const listed = new Set<K>([...leaving, ...keys]);
    for (const key of held.keys()) if (!listed.has(key)) held.delete(key);
  };

  return {
    setOrder: (next, known = []) => {
      leaving = keys.slice(view.start, Math.min(view.end, view.start + pageSize));
      keys = next;
      order += 1;
      requested = undefined;
      for (const row of known) held.set(keyOf(row), { row, order });
      drop();
      load();
      if (known.length > 0) notify();
    },
    view: (start, end) => {
      view = { start, end };
      load();
    },
    prepare: (index, ready) => {
      going = undefined;
      going = { keys: readRound(keys, index, unread), ready };
      arrive();
    },
    prepareOrder: (next, index, ready) => {
      // Its order reads them again once it comes: what is held will do until then.
      const missing = (near: readonly K[]) =>
        near.filter((key) => !held.has(key) && !reading.has(key));
      coming = [...coming, { keys: readRound(next, index, missing), ready }];
      arrive();
    },
    row: (index) => {
      const key = keys[index];
      return key === undefined ? undefined : held.get(key)?.row;
    },
    rowOf: (key) => held.get(key)?.row,
    revision: () => revision,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    stats: () => ({ ...counts, held: held.size }),
  };
};
