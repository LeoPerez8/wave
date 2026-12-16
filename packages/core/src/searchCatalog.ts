/**
 * Search's catalog: one search index over several sources (artists, albums,
 * songs, playlists, genres), kept up to date source by source.
 *
 * - Each source is prepared on its own. Rows given again unchanged (the same
 *   array) keep what was prepared; a changed source is prepared again alone,
 *   and the index is put together from every source's prepared entries.
 * - Preparing goes in steps of a bounded number of entries, so the app can
 *   spread it over idle moments: a keystroke or a frame is never kept waiting
 *   for the whole Library.
 * - Searches use the last index while a source is prepared again. Until
 *   every source has been prepared once, the index holds those that have
 *   (`complete` says when all have), so a search works with what is ready.
 * - Once nothing follows the sources (`unfollowed`: the screen searching
 *   them let go), they may change unseen: there is no index until every
 *   source is given again and prepared, so a search never finds what the
 *   Library has since lost. Rows given again unchanged need no preparing.
 *
 * The index finds what `createSearchIndex` over every source's entries, in
 * source order, finds, but looks a query up by its first letters
 * (`searchPostings.ts`, #2248): a keystroke checks the entries it can match,
 * not the whole Library. A row patched in alone (an edit, a download, a
 * deletion) changes the lookup in place; indexes made before keep their
 * results.
 */

import {
  type Indexed,
  memoize,
  normalizeSearchText,
  prepareSearchEntry,
  type SearchEntry,
  type SearchIndex,
} from "./search.ts";
import {
  addSearchPosting,
  createSearchPostings,
  editsInSearchPostings,
  editSearchPostings,
  type SearchPostings,
  searchIndexOverPostings,
  searchPostingsView,
} from "./searchPostings.ts";

export interface SearchCatalogStats {
  /** Entries in the current index. */
  readonly entries: number;
  /** Entries prepared so far (reused sources prepare none). */
  readonly prepared: number;
  /** Indexes put together so far. */
  readonly indexes: number;
  /** Entries filed in a source's lookup so far: what keeping the lookup costs (#2248). */
  readonly filed: number;
}

export interface SearchCatalog<S extends string, E extends SearchEntry> {
  /**
   * Source [source]'s rows are now [rows], found as [entryOf] makes them. The
   * same array as last time changes nothing. With [keyOf] (a row's id), a
   * row whose entry has the same texts as the last prepared one of its key
   * keeps what was prepared: rows read again are prepared only where they
   * changed.
   */
  readonly update: <R>(
    source: S,
    rows: readonly R[],
    entryOf: (row: R) => E,
    keyOf?: (row: R) => string | number,
  ) => void;
  /**
   * Puts [rows] into source [source]'s latest rows in place of the rows with
   * their keys, each where [compare] (the order the source's rows are read
   * in) files it, as `update` with those rows would: a scan batch or a
   * download shows without reading the whole source again, and only the rows
   * patched are prepared. Needs rows given with keys (`update`'s [keyOf]);
   * without them it changes nothing and returns false. When [requested] is
   * supplied, keys requested but absent from the read have been removed.
   */
  readonly patch: <R>(
    source: S,
    rows: readonly R[],
    compare: (a: R, b: R) => number,
    requested?: readonly Key[],
  ) => boolean;
  /** Source [source]'s latest rows (given or patched), or null before the first. */
  readonly rows: (source: S) => readonly unknown[] | null;
  /**
   * Prepares at most [budget] entries of the sources that changed; returns
   * whether there is more to prepare.
   */
  readonly work: (budget: number) => boolean;
  /**
   * The current index over the sources prepared so far, or null before the
   * first is (and, after `unfollowed`, until every source is given again and
   * prepared). The same object until a source changes.
   */
  readonly index: () => SearchIndex<E> | null;
  /**
   * Nothing follows the sources any more, so they may change unseen: no
   * index until each is given again (`update`) and its rows are prepared.
   */
  readonly unfollowed: () => void;
  /** Whether every source has been prepared once: until then the index holds only those that have. */
  readonly complete: () => boolean;
  readonly stats: () => SearchCatalogStats;
}

type Key = string | number;

interface Pending<E> {
  readonly rows: readonly unknown[];
  readonly entryOf: (row: unknown) => E;
  readonly keyOf: ((row: unknown) => Key) | undefined;
  readonly done: Indexed<E>[];
  /** The prepared entries by key, filled as [done] is; null without keys. */
  readonly keyed: Map<Key, Indexed<E>> | null;
  readonly edit?:
    | { from: number; to: number; rank: number }
    | { from: number; removed: Key }
    | { inserted: number; rank: number }
    | { placed: readonly Placed[]; gone: readonly Key[] };
  readonly normalize: (text: string) => string;
  /** The lookup over [done], filled as it is; null for an edit. */
  readonly postings: SearchPostings<E> | null;
}

interface Current<E> {
  readonly rows: readonly unknown[];
  readonly entries: readonly Indexed<E>[];
  /** The entries by key, when the rows were given with keys. */
  readonly byKey: Map<Key, Indexed<E>> | null;
  /** The lookup over [entries]. */
  readonly postings: SearchPostings<E>;
}

/**
 * How many entries edits in place may add to or remove from a source's lookup
 * before the next patch prepares the source again, starting it afresh.
 */
const editLimit = (entries: number): number => 256 + (entries >> 3);

/** The most rows a patch puts in place at once: about one step of preparing (the app's 250). */
const PATCH_IN_PLACE = 256;

/** A row patched in place: where it lands in the source's rows, with what rank. */
interface Placed {
  readonly at: number;
  readonly rank: number;
}

/**
 * Where [added] (sorted by [order]) land among [base]'s rows less those with [keys], as the
 * merge of a patch puts them, each with a rank between its kept neighbours' ([ranks], parallel
 * to [base]) so that no kept row is ranked again. Null when a gap can't take its rows' ranks.
 */
const placeRows = (
  base: readonly unknown[],
  ranks: (at: number) => number,
  added: readonly unknown[],
  keys: ReadonlySet<Key>,
  keyOf: (row: unknown) => Key,
  order: (a: unknown, b: unknown) => number,
): { rows: unknown[]; placed: Placed[] } | null => {
  // Each added row goes after every base row that sorts with or before it, as the merge does.
  const slots = added.map((row) => {
    let low = 0;
    let high = base.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (order(row, base[mid]) < 0) high = mid;
      else low = mid + 1;
    }
    return low;
  });
  const rows: unknown[] = [];
  const placed: Placed[] = [];
  let next = 0;
  let below: number | undefined;
  /** Ranks the added rows waiting in [run] between [below] and [above]. */
  const run: number[] = [];
  const settle = (above: number | undefined): boolean => {
    const count = run.length;
    let last = below;
    for (let n = 0; n < count; n++) {
      const rank =
        below === undefined
          ? above === undefined
            ? n
            : above - (count - n)
          : above === undefined
            ? below + n + 1
            : below + ((above - below) * (n + 1)) / (count + 1);
      if ((last !== undefined && rank <= last) || (above !== undefined && rank >= above))
        return false;
      placed.push({ at: run[n]!, rank });
      last = rank;
    }
    run.length = 0;
    return true;
  };
  for (let at = 0; at <= base.length; at++) {
    while (next < added.length && slots[next] === at) {
      run.push(rows.length);
      rows.push(added[next++]);
    }
    if (at === base.length) break;
    const row = base[at];
    if (keys.has(keyOf(row))) continue;
    const rank = ranks(at);
    if (!settle(rank)) return null;
    below = rank;
    rows.push(row);
  }
  return settle(undefined) ? { rows, placed } : null;
};

/** Whether [a] and [b] are searched by the same texts. */
const sameTexts = (a: SearchEntry, b: SearchEntry): boolean => {
  if (a.kind !== b.kind || a.name !== b.name) return false;
  const left = a.also ?? [];
  const right = b.also ?? [];
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return false;
  return true;
};

interface Source<E> {
  readonly group: number;
  /** The rows the prepared entries are for, and the entries; null before the first. */
  current: Current<E> | null;
  /** Rows being prepared, or null. */
  pending: Pending<E> | null;
  /** The rows last given (`update`), or null when none were since `unfollowed`. */
  given: readonly unknown[] | null;
  /** How the latest rows were given, for patching them. */
  way: {
    readonly entryOf: (row: unknown) => E;
    readonly keyOf: ((row: unknown) => Key) | undefined;
  } | null;
}

export const createSearchCatalog = <S extends string, E extends SearchEntry>(
  sources: readonly S[],
): SearchCatalog<S, E> => {
  const bySource = new Map<S, Source<E>>(
    sources.map((name, group) => [
      name,
      { group, current: null, pending: null, given: null, way: null },
    ]),
  );
  let index: SearchIndex<E> | null = null;
  let entries = 0;
  let prepared = 0;
  let indexes = 0;
  let filed = 0;
  /** Since `unfollowed`, until every source given again is prepared. */
  let waiting = false;

  const sourceOf = (name: S): Source<E> => {
    const source = bySource.get(name);
    if (source === undefined) throw new Error(`Unknown search source ${name}`);
    return source;
  };

  /** Puts the index together from every source prepared so far. */
  const assemble = (): void => {
    const views = [];
    entries = 0;
    for (const source of bySource.values())
      if (source.current !== null) {
        views.push(searchPostingsView(source.current.postings));
        entries += source.current.entries.length;
      }
    index = searchIndexOverPostings(views);
    indexes++;
  };

  /** Whether every source's prepared rows are the ones given since `unfollowed`. */
  const caughtUp = (): boolean => {
    for (const source of bySource.values())
      if (source.given === null || source.current?.rows !== source.given) return false;
    return true;
  };

  const update = <R>(
    name: S,
    rows: readonly R[],
    entryOf: (row: R) => E,
    keyOf?: (row: R) => Key,
  ): void => {
    const source = sourceOf(name);
    source.given = rows;
    source.way = {
      entryOf: entryOf as (row: unknown) => E,
      keyOf: keyOf as ((row: unknown) => Key) | undefined,
    };
    if (source.pending?.rows === rows) return;
    // The prepared rows again (or back to them): nothing to prepare.
    if (source.current?.rows === rows) {
      source.pending = null;
      return;
    }
    source.pending = {
      rows,
      entryOf: entryOf as (row: unknown) => E,
      keyOf: keyOf as ((row: unknown) => Key) | undefined,
      done: [],
      keyed: keyOf === undefined ? null : new Map(),
      normalize: memoize(normalizeSearchText),
      postings: createSearchPostings(),
    };
  };

  const latestRows = (source: Source<E>): readonly unknown[] | null =>
    source.pending?.rows ?? source.given ?? source.current?.rows ?? null;

  return {
    update,
    patch: (name, rows, compare, requested) => {
      const source = sourceOf(name);
      const base = latestRows(source);
      const keyOf = source.way?.keyOf;
      if (base === null || keyOf === undefined || source.way === null) return false;
      const order = compare as (a: unknown, b: unknown) => number;
      // A single existing row can move without preparing all the rows it passes.
      // Rank is only the final search tie breaker. Renumber in the normal sliced
      // rebuild if repeated insertions leave no representable gap.
      const current = source.current;
      const keys = new Set(requested);
      for (const row of rows) keys.add(keyOf(row));
      if (keys.size === 0) return true;
      if (
        keys.size === 1 &&
        current?.rows === base &&
        current.byKey &&
        !source.pending &&
        editsInSearchPostings(current.postings) < editLimit(current.entries.length)
      ) {
        const key = keys.values().next().value!;
        const previous = current.byKey.get(key);
        if (!previous && rows.length === 0) return true;
        if (!previous && rows.length === 1) {
          // A new row (a download landing) slots in between its neighbours.
          const row = rows[0]!;
          const sourceEntries = current.entries;
          let low = 0,
            high = base.length;
          while (low < high) {
            const mid = (low + high) >>> 1;
            if (order(base[mid], row) <= 0) low = mid + 1;
            else high = mid;
          }
          const before = sourceEntries[low - 1]?.order;
          const after = sourceEntries[low]?.order;
          const rank =
            before === undefined
              ? (after ?? 1) - 1
              : after === undefined
                ? before + 1
                : (before + after) / 2;
          if ((before === undefined || before < rank) && (after === undefined || rank < after)) {
            const next = base.slice();
            next.splice(low, 0, row);
            source.given = next;
            source.pending = {
              rows: next,
              entryOf: source.way.entryOf,
              keyOf,
              done: [],
              keyed: current.byKey,
              edit: { inserted: low, rank },
              normalize: normalizeSearchText,
              postings: null,
            };
            return true;
          }
        }
        if (previous) {
          const sourceEntries = current.entries;
          let low = 0,
            high = base.length;
          while (low < high) {
            const mid = (low + high) >>> 1;
            if (sourceEntries[mid]!.order < previous.order) low = mid + 1;
            else high = mid;
          }
          const from = low;
          const next = base.slice();
          if (rows.length === 0) {
            next.splice(from, 1);
            source.given = next;
            source.pending = {
              rows: next,
              entryOf: source.way.entryOf,
              keyOf,
              done: [],
              keyed: current.byKey,
              edit: { from, removed: key },
              normalize: normalizeSearchText,
              postings: null,
            };
            return true;
          }
          const row = rows[0]!;
          // Equal keys keep their original position among tied matches.
          const unchanged = order(base[from], row) === 0;
          let to = from;
          if (!unchanged) {
            next.splice(from, 1);
            low = 0;
            high = next.length;
            while (low < high) {
              const mid = (low + high) >>> 1;
              if (order(next[mid], row) <= 0) low = mid + 1;
              else high = mid;
            }
            to = low;
          }
          const rankAt = (slot: number) => sourceEntries[slot >= from ? slot + 1 : slot]?.order;
          const before = rankAt(to - 1);
          const after = rankAt(to);
          const rank =
            from === to
              ? previous.order
              : before === undefined
                ? (after ?? 1) - 1
                : after === undefined
                  ? before + 1
                  : (before + after) / 2;
          if ((before === undefined || before < rank) && (after === undefined || rank < after)) {
            if (unchanged) next[to] = row;
            else next.splice(to, 0, row);
            source.given = next;
            source.pending = {
              rows: next,
              entryOf: source.way.entryOf,
              keyOf,
              done: [],
              keyed: current.byKey,
              edit: { from, to, rank },
              normalize: normalizeSearchText,
              postings: null,
            };
            return true;
          }
        }
      }
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
      const added = [...rows].sort(order);
      // A scan batch goes in place too: its rows are prepared and filed, the rest keep theirs.
      if (
        keys.size <= PATCH_IN_PLACE &&
        current?.rows === base &&
        current.byKey &&
        !source.pending &&
        editsInSearchPostings(current.postings) + 2 * keys.size < editLimit(current.entries.length)
      ) {
        const { entries: kept } = current;
        const at = placeRows(base, (slot) => kept[slot]!.order, added, keys, keyOf, order);
        if (at !== null) {
          source.given = at.rows;
          source.pending = {
            rows: at.rows,
            entryOf: source.way.entryOf,
            keyOf,
            done: [],
            keyed: current.byKey,
            edit: { placed: at.placed, gone: [...keys] },
            normalize: normalizeSearchText,
            postings: null,
          };
          return true;
        }
      }
      const merged: unknown[] = [];
      let next = 0;
      for (const row of base) {
        if (keys.has(keyOf(row))) continue;
        while (next < added.length && order(added[next], row) < 0) merged.push(added[next++]);
        merged.push(row);
      }
      while (next < added.length) merged.push(added[next++]);
      update(name, merged, source.way.entryOf, keyOf);
      return true;
    },
    rows: (name) => latestRows(sourceOf(name)),
    work: (budget) => {
      let left = Math.max(1, budget);
      let changed = false;
      for (const source of bySource.values()) {
        const pending = source.pending;
        if (pending === null) continue;
        const { rows, done, entryOf, keyOf, keyed, edit, normalize, postings } = pending;
        if (edit && source.current && keyed && keyOf) {
          const lookup = source.current.postings;
          if ("placed" in edit) {
            // The rows patched leave and come back at their places; the others keep their entries.
            const gone = new Map<Key, Indexed<E>>();
            for (const key of edit.gone) {
              const previous = keyed.get(key);
              if (previous === undefined) continue;
              gone.set(key, previous);
              keyed.delete(key);
              editSearchPostings(lookup, previous, null);
            }
            const removed = new Set(gone.values());
            const was = source.current.entries;
            const next: Indexed<E>[] = [];
            let from = 0;
            let placed = 0;
            for (let at = 0; at < rows.length; at++) {
              const place = edit.placed[placed];
              if (place?.at === at) {
                placed++;
                const row = rows[at];
                const key = keyOf(row);
                const entry = entryOf(row);
                const last = gone.get(key);
                let item: Indexed<E>;
                if (last !== undefined && sameTexts(last.entry, entry))
                  item = { ...last, entry, order: place.rank };
                else {
                  item = prepareSearchEntry(entry, source.group, place.rank, normalize);
                  prepared++;
                }
                next.push(item);
                keyed.set(key, item);
                editSearchPostings(lookup, null, item);
                filed++;
                continue;
              }
              while (removed.has(was[from]!)) from++;
              next.push(was[from++]!);
            }
            source.current = { rows, entries: next, byKey: keyed, postings: lookup };
            source.pending = null;
            changed = true;
            left -= edit.placed.length;
            if (left <= 0) break;
            continue;
          }
          const next = source.current.entries.slice();
          if ("removed" in edit) {
            const [gone] = next.splice(edit.from, 1);
            keyed.delete(edit.removed);
            editSearchPostings(lookup, gone!, null);
          } else if ("inserted" in edit) {
            const row = rows[edit.inserted];
            const item = prepareSearchEntry(entryOf(row), source.group, edit.rank, normalize);
            prepared++;
            next.splice(edit.inserted, 0, item);
            keyed.set(keyOf(row), item);
            editSearchPostings(lookup, null, item);
            filed++;
          } else {
            const { from, to, rank } = edit;
            const row = rows[to];
            const entry = entryOf(row);
            const previous = next[from]!;
            const unchanged = sameTexts(previous.entry, entry);
            const item = unchanged
              ? { ...previous, entry, order: rank }
              : prepareSearchEntry(entry, source.group, rank, normalize);
            if (!unchanged) prepared++;
            if (from === to) next[to] = item;
            else {
              next.splice(from, 1);
              next.splice(to, 0, item);
            }
            keyed.set(keyOf(row), item);
            editSearchPostings(lookup, previous, item);
            filed++;
          }
          source.current = { rows, entries: next, byKey: keyed, postings: lookup };
          source.pending = null;
          changed = true;
          if (--left <= 0) break;
          continue;
        }
        const before = keyOf === undefined ? null : (source.current?.byKey ?? null);
        const start = done.length;
        const end = Math.min(rows.length, start + left);
        for (let order = start; order < end; order++) {
          const row = rows[order];
          const key = keyed === null ? undefined : keyOf!(row);
          const last = key === undefined ? undefined : before?.get(key);
          const sameRow =
            last !== undefined &&
            source.current?.rows[order] === row &&
            source.current?.entries[order] === last;
          if (
            last !== undefined &&
            sameRow &&
            last.order === order &&
            last.group === source.group
          ) {
            done.push(last);
            keyed!.set(key!, last);
            addSearchPosting(postings!, last);
            filed++;
            continue;
          }
          const entry = entryOf(row);
          let item: Indexed<E>;
          if (last !== undefined && sameTexts(last.entry, entry)) {
            const currentEntry = sameRow ? last.entry : entry;
            item = { ...last, entry: currentEntry, group: source.group, order };
          } else {
            item = prepareSearchEntry(entry, source.group, order, normalize);
            prepared++;
          }
          done.push(item);
          addSearchPosting(postings!, item);
          filed++;
          if (key !== undefined) {
            keyed!.set(key, item);
          }
        }
        left -= end - start;
        if (done.length === rows.length) {
          source.current = { rows, entries: done, byKey: keyed, postings: postings! };
          source.pending = null;
          changed = true;
        }
        if (left <= 0) break;
      }
      if (changed) assemble();
      for (const source of bySource.values()) if (source.pending !== null) return true;
      return false;
    },
    index: () => {
      if (waiting && caughtUp()) waiting = false;
      return waiting ? null : index;
    },
    unfollowed: () => {
      waiting = true;
      for (const source of bySource.values()) source.given = null;
    },
    complete: () => {
      for (const source of bySource.values()) if (source.current === null) return false;
      return true;
    },
    stats: () => ({ entries, prepared, indexes, filed }),
  };
};
