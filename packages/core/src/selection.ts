/**
 * Selection: items checked in a list (songs, albums, artists, playlists…) so
 * one action can act on all of them. Items are known by a key that survives
 * re-sorting (their id), so changing a list's sort keeps the same items
 * selected. A selection is immutable: every change returns a new one.
 */

export interface Selection<K> {
  readonly keys: ReadonlySet<K>;
}

/** Nothing checked. */
export const NO_SELECTION: Selection<never> = { keys: new Set() };

/** A selection of these keys. */
export const selectionOf = <K>(keys: Iterable<K>): Selection<K> => ({ keys: new Set(keys) });

/**
 * Checks [key], or unchecks it when it is already checked. A selection
 * remembers the order its keys were checked in.
 */
export const toggleSelected = <K>(selection: Selection<K>, key: K): Selection<K> => {
  const keys = new Set(selection.keys);
  if (keys.has(key)) keys.delete(key);
  else keys.add(key);
  return { keys };
};

/** Unchecks everything. */
export const clearSelection = <K = never>(): Selection<K> => NO_SELECTION;

export const isSelected = <K>(selection: Selection<K>, key: K): boolean => selection.keys.has(key);

/** How many items are checked. */
export const selectedCount = (selection: Selection<unknown>): number => selection.keys.size;

/**
 * [selection] with only the keys among [keys] still checked: a list whose rows can go while
 * selecting unchecks the ones that went. The same selection when none did.
 */
export const selectionWithin = <K>(selection: Selection<K>, keys: Iterable<K>): Selection<K> => {
  const there = new Set(keys);
  const left = [...selection.keys].filter((key) => there.has(key));
  return left.length === selection.keys.size ? selection : selectionOf(left);
};

// Only an order verified all the way to its last key can use each row
// position as the sole target of a check. Moved or tied keys keep the
// last occurrence for row actions, but selection must visit every copy.
const indexRows = <T, K>(list: readonly T[], keys: readonly K[]) => {
  let previous = -Infinity;
  for (const key of keys) {
    const id = typeof key === "string" || typeof key === "number" ? Number(key) : NaN;
    if (!(id > previous)) {
      const positions = new Map<K, number>();
      keys.forEach((key, index) => positions.set(key, index));
      return {
        lookup: (key: K) => {
          const index = positions.get(key);
          return index === undefined ? undefined : list[index];
        },
        uniquePosition: undefined,
      };
    }
    previous = id;
  }
  const uniquePosition = (key: K) => {
    if (typeof key !== "string" && typeof key !== "number") return undefined;
    const id = Number(key);
    let low = 0;
    let high = keys.length;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      const candidate = keys[mid]!;
      if (candidate === key) return mid;
      if (Number(candidate) < id) low = mid + 1;
      else high = mid;
    }
    return undefined;
  };
  return {
    lookup: (key: K) => {
      const index = uniquePosition(key);
      return index === undefined ? undefined : list[index];
    },
    uniquePosition,
  };
};

/**
 * One immutable order, including rows that cannot be checked. Without reorder
 * keys the first header or bar read gathers eligible rows and targets together.
 * When the list already needs keys for reordering, find targets among those
 * keys and let the header discover eligibility incrementally.
 */
export const selectableRows = <T, K>(
  list: readonly T[],
  keyOf: (item: T) => K,
  checkable: (item: T) => boolean,
  // Live keys omitted by the reader can keep a check, but provide no action target.
  omitted?: readonly K[],
) => {
  let order: readonly K[] | undefined;
  const reorderKeys = () => (order ??= list.map(keyOf));
  let index: ReturnType<typeof indexRows<T, K>> | undefined;
  const eligible: T[] = [];
  let cursor = 0;
  // One more eligible row than checks proves All false, even with foreign
  // checks. A drag advances this prefix at most once across the whole list.
  const advance = (count: number, collect?: (item: T) => void) => {
    while (cursor < list.length && eligible.length <= count) {
      const item = list[cursor++]!;
      if (!checkable(item)) continue;
      eligible.push(item);
      collect?.(item);
    }
  };
  // Share the first pass between header and bar only while its selection lives.
  let first: WeakMap<Selection<K>, readonly T[]> | undefined;
  const items = (selection?: Selection<K>, missing?: Set<K>): readonly T[] => {
    if (cursor === list.length) return eligible;
    if (selection) {
      const checked: T[] = [];
      const collect = (item: T) => {
        const key = keyOf(item);
        missing?.delete(key);
        if (selection.keys.has(key)) checked.push(item);
      };
      for (const item of eligible) collect(item);
      advance(list.length, collect);
      first = new WeakMap([[selection, checked]]);
    } else advance(list.length);
    return eligible;
  };
  return {
    reorderKeys,
    /** Requested only by a list that needs row actions on its full order. */
    rowLookup: () => (index ??= indexRows(list, reorderKeys())).lookup,
    items: () => items(),
    /** Only for a complete replacement order. Share its first read with the header and bar. */
    retain: (selection: Selection<K>) => {
      const missing = new Set(selection.keys);
      if (omitted) for (const key of omitted) missing.delete(key);
      if (cursor < list.length) items(selection, missing);
      else for (const item of eligible) missing.delete(keyOf(item));
      if (missing.size === 0) return selection;
      const left = selectionOf([...selection.keys].filter((key) => !missing.has(key)));
      const checked = first?.get(selection);
      if (checked) first?.set(left, checked);
      return left;
    },
    allSelected: (selection: Selection<K>) => {
      if (order && cursor < list.length) {
        advance(selection.keys.size);
        return allSelected(selection, eligible, keyOf);
      }
      const rows = items(selection);
      const checked = first?.get(selection);
      return checked === undefined
        ? allSelected(selection, rows, keyOf)
        : rows.length > 0 && rows.length === selection.keys.size && checked.length === rows.length;
    },
    selected: (selection: Selection<K>) => {
      if (order) {
        const shared = first?.get(selection);
        if (shared) return shared;
        const keys = selection.keys;
        // Iterating a drag's lazy set would materialize every flip.
        const few = keys.size <= 2 && keys instanceof Set ? [...keys] : undefined;
        if (few && index?.uniquePosition) {
          const positions = few.map(index.uniquePosition).filter((at) => at !== undefined);
          return positions
            .sort((a, b) => a - b)
            .map((at) => list[at]!)
            .filter(checkable);
        }
        const checked = selectedInOrder(selection, eligible, keyOf);
        // A key can occur more than once, including across the eligibility cursor.
        for (let i = cursor; i < order.length; i++) {
          const key = order[i]!;
          if (!(few ? few.includes(key) : keys.has(key))) continue;
          const item = list[i]!;
          if (checkable(item)) checked.push(item);
        }
        return checked;
      }
      const rows = items(selection);
      return first?.get(selection) ?? selectedInOrder(selection, rows, keyOf);
    },
  };
};

/** Checks every item of [list]. */
export const selectAll = <T, K>(list: readonly T[], keyOf: (item: T) => K): Selection<K> =>
  selectionOf(list.map(keyOf));

/** Whether every item of a non-empty [list] is checked (and nothing else). */
export const allSelected = <T, K>(
  selection: Selection<K>,
  list: readonly T[],
  keyOf: (item: T) => K,
): boolean =>
  list.length > 0 &&
  selection.keys.size === list.length &&
  list.every((item) => selection.keys.has(keyOf(item)));

/**
 * The checked items of [list], in the list's order (not the order they were
 * checked in); items that left the list drop out.
 */
export const selectedInOrder = <T, K>(
  selection: Selection<K>,
  list: readonly T[],
  keyOf: (item: T) => K,
): T[] => list.filter((item) => selection.keys.has(keyOf(item)));

/**
 * [list] followed by the checked items that are no longer in it (found with
 * [lookup]), in the order they were checked: a list whose content changes
 * (search results as the query changes) keeps its checked items, and they act
 * after the ones it shows. Keys [lookup] doesn't know are left out.
 */
export const withSelectedKept = <T, K>(
  list: readonly T[],
  selection: Selection<K>,
  keyOf: (item: T) => K,
  lookup: (key: K) => T | undefined,
): T[] => {
  const shown = new Set(list.map(keyOf));
  const kept: T[] = [];
  for (const key of selection.keys) {
    if (shown.has(key)) continue;
    const item = lookup(key);
    if (item !== undefined) kept.push(item);
  }
  return kept.length === 0 ? [...list] : [...list, ...kept];
};
