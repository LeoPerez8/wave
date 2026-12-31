/** What a song list shows: its rows, in which order, narrowed by which words. */
export interface ShownList<T> {
  readonly rows: readonly T[];
  /** The order chosen, by a key of its own; left out where the list doesn't know of one. */
  readonly sort?: string | undefined;
  /** Its rows may also change places under the same order (a playlist's own, release dates coming in). */
  readonly reorders?: boolean | undefined;
  /** Find's words; empty while it narrows nothing. */
  readonly query: string;
}

/** How a list went from one set of rows to the next, for the eye. */
export type RowChange =
  /** The whole list changed at once: nothing in it can be followed. */
  | { readonly kind: "none" }
  /** Another order was [chosen]: the rows walk to it. One that came by itself fades in. */
  | { readonly kind: "sorted"; readonly chosen: boolean }
  /** Rows went or came: those that stay close up or make room, and [arrived] fade in. */
  | { readonly kind: "moved"; readonly arrived: ReadonlySet<string> };

/** More rows than this at once are another list (a scan's songs, a sync), not something done to it. */
const FEW = 3;
const NONE: RowChange = { kind: "none" };
const NO_KEYS: ReadonlySet<string> = new Set();

/** Whether [now] is [before] with one of its rows moved, as a drag leaves it. */
const oneMoved = (before: readonly string[], now: readonly string[]): boolean => {
  const first = before.findIndex((key, index) => key !== now[index]);
  const last = before.findLastIndex((key, index) => key !== now[index]);
  const shifts = (from: readonly string[], to: readonly string[]): boolean =>
    from.slice(first + 1, last + 1).every((key, index) => key === to[first + index]);
  return first === -1 || shifts(before, now) || shifts(now, before);
};

/**
 * Whether the row [anchor], the first in sight, now has another place: the list moves its scroll by
 * as much, so what is in sight stays put and nothing should slide.
 */
export const changedAbove = <T>(
  before: readonly T[],
  now: readonly T[],
  keyOf: (item: T, index: number) => string,
  anchor: string,
): boolean => {
  const at = (rows: readonly T[]) => rows.findIndex((row, index) => keyOf(row, index) === anchor);
  return at(before) !== at(now);
};

/** The same songs in another order, by more than a drag. */
const reordered = (before: readonly string[], now: readonly string[]): boolean => {
  if (oneMoved(before, now)) return false;
  const known = new Set(before);
  return now.every((key) => known.has(key));
};

/**
 * What changed from [before] to [now]. The rows are walked together once, and only as far as the
 * lists differ by a few songs: Songs may hold tens of thousands.
 */
export const rowChange = <T>(
  before: ShownList<T>,
  now: ShownList<T>,
  keyOf: (item: T, index: number) => string,
): RowChange => {
  if (before.rows === now.rows) return NONE;
  if (before.sort !== now.sort) return { kind: "sorted", chosen: true };
  if (before.query !== now.query) return { kind: "moved", arrived: NO_KEYS };
  const grown = now.rows.length - before.rows.length;
  if (grown === 0 && (now.sort === undefined || now.reorders))
    return reordered(before.rows.map(keyOf), now.rows.map(keyOf))
      ? { kind: "sorted", chosen: false }
      : NONE;
  if (grown === 0 || Math.abs(grown) > FEW || before.rows.length === 0) return NONE;
  const [longer, shorter] = grown > 0 ? [now.rows, before.rows] : [before.rows, now.rows];
  const extra = new Set<string>();
  let at = 0;
  for (const [index, item] of longer.entries()) {
    const other = shorter[at];
    const same =
      at < shorter.length && (item === other || keyOf(item, index) === keyOf(other as T, at));
    if (same) at++;
    else if (extra.size === Math.abs(grown)) return NONE;
    else extra.add(keyOf(item, index));
  }
  return { kind: "moved", arrived: grown > 0 ? extra : NO_KEYS };
};
