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

/**
 * What Select to Here does from [target] (a long press while selecting): the
 * rows of [shown] (the list in the order it shows them now, after its sort
 * and its search) between the anchor and [target], both included, in either
 * direction. The anchor is the most recently checked key [shown] has; keys a
 * search hides are passed over. Rows [canSelect] refuses (an unavailable
 * song) stay out and are counted in `skipped`. `adds` is how many rows the
 * range would newly check; `keys` are every selectable row of the range, from
 * the anchor to [target].
 *
 * Blocked: `same` when [target] is the anchor itself (the long press does
 * nothing), `noAnchor` when no checked key is shown, `nothingNew` when every
 * selectable row between them is already checked.
 */
export type SelectionRange<K> =
  | {
      readonly ok: true;
      readonly anchor: K;
      readonly keys: readonly K[];
      readonly adds: number;
      readonly skipped: number;
    }
  | {
      readonly ok: false;
      readonly blocked: "same" | "noAnchor" | "nothingNew";
      readonly anchor?: K | undefined;
    };

export const selectionRange = <T, K>(
  selection: Selection<K>,
  shown: readonly T[],
  keyOf: (item: T) => K,
  target: K,
  canSelect: (item: T) => boolean = () => true,
): SelectionRange<K> => {
  const places = new Map<K, number>();
  shown.forEach((item, index) => places.set(keyOf(item), index));
  const to = places.get(target);
  let from: number | undefined;
  let anchor: K | undefined;
  // The last checked key the list shows: a Set keeps the order keys were checked in.
  for (const key of [...selection.keys].reverse()) {
    const place = places.get(key);
    if (place !== undefined) {
      from = place;
      anchor = key;
      break;
    }
  }
  if (from === undefined || anchor === undefined || to === undefined)
    return { ok: false, blocked: "noAnchor" };
  if (from === to) return { ok: false, blocked: "same", anchor };
  const step = to > from ? 1 : -1;
  const keys: K[] = [];
  let skipped = 0;
  let adds = 0;
  for (let index = from; ; index += step) {
    const item = shown[index]!;
    if (canSelect(item)) {
      const key = keyOf(item);
      keys.push(key);
      if (!selection.keys.has(key)) adds += 1;
    } else skipped += 1;
    if (index === to) break;
  }
  if (adds === 0) return { ok: false, blocked: "nothingNew", anchor };
  return { ok: true, anchor, keys, adds, skipped };
};

/**
 * Checks [keys] too, never unchecking anything: new keys join in the order
 * given, and the last one becomes the newest checked, so the next Select to
 * Here starts from it.
 */
export const extendSelection = <K>(selection: Selection<K>, keys: readonly K[]): Selection<K> => {
  const next = new Set(selection.keys);
  for (const key of keys) next.add(key);
  const last = keys.at(-1);
  if (last !== undefined) {
    next.delete(last);
    next.add(last);
  }
  return { keys: next };
};

/** The kinds a flat selectable list holds, for Select to Here's line. */
export type SelectionRangeKind = "track" | "album" | "artist" | "playlist" | "genre";
