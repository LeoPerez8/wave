/**
 * Drag-select (A3, a photo gallery's drag over rows): while selecting, a
 * finger dragged over a list's rows checks or unchecks every row between
 * where it started and where it is now. The first row decides: starting on an
 * unchecked row checks, on a checked one unchecks. The range follows the
 * finger, so a row the finger moves back over returns to the state it had
 * before the drag. Rows the list can't check (a playlist's unavailable entry)
 * are passed over.
 *
 * The app owns the gesture and turns the finger's position into an index of
 * [order], the keys in the order the list shows them now (after its sort and
 * its search). Core owns which rows change.
 */

import type { Selection } from "./selection.ts";

/** What a drag's steps share: each key's row, and every check that flipped so far, in order. */
interface DragLog<K> {
  readonly before: ReadonlySet<K>;
  readonly flips: { readonly key: K; readonly checked: boolean }[];
  /** Each flipped key's flips, as indices of [flips]. */
  readonly of: Map<K, number[]>;
}

/**
 * The keys checked after the first [length] flips of a drag, without copying the thousands
 * checked before it. Walking them gives the order a copied set would: a key checked again goes last.
 */
class DragKeys<K> implements ReadonlySet<K> {
  readonly size: number;
  readonly log: DragLog<K>;
  readonly length: number;
  #whole: Set<K> | null = null;
  constructor(log: DragLog<K>, length: number, size: number) {
    this.log = log;
    this.length = length;
    this.size = size;
  }
  has(key: K): boolean {
    const flips = this.log.of.get(key);
    if (flips !== undefined)
      for (let at = flips.length - 1; at >= 0; at -= 1)
        if (flips[at]! < this.length) return this.log.flips[flips[at]!]!.checked;
    return this.log.before.has(key);
  }
  whole(): Set<K> {
    if (this.#whole !== null) return this.#whole;
    const keys = new Set(this.log.before);
    for (let at = 0; at < this.length; at += 1) {
      const { key, checked } = this.log.flips[at]!;
      if (checked) keys.add(key);
      else keys.delete(key);
    }
    return (this.#whole = keys);
  }
  forEach(run: (value: K, key: K, set: ReadonlySet<K>) => void, self?: unknown): void {
    for (const key of this.whole()) run.call(self, key, key, this);
  }
  entries() {
    return this.whole().entries();
  }
  keys() {
    return this.whole().keys();
  }
  values() {
    return this.whole().values();
  }
  [Symbol.iterator]() {
    return this.whole().values();
  }
  union<U>(other: ReadonlySetLike<U>) {
    return this.whole().union(other);
  }
  intersection<U>(other: ReadonlySetLike<U>) {
    return this.whole().intersection(other);
  }
  difference<U>(other: ReadonlySetLike<U>) {
    return this.whole().difference(other);
  }
  symmetricDifference<U>(other: ReadonlySetLike<U>) {
    return this.whole().symmetricDifference(other);
  }
  isSubsetOf(other: ReadonlySetLike<unknown>) {
    return this.whole().isSubsetOf(other);
  }
  isSupersetOf(other: ReadonlySetLike<unknown>) {
    return this.whole().isSupersetOf(other);
  }
  isDisjointFrom(other: ReadonlySetLike<unknown>) {
    return this.whole().isDisjointFrom(other);
  }
}

export interface DragSelect<K> {
  /** The keys in the order the list shows them, when the drag started. */
  readonly order: readonly K[];
  /** Whether each row of [order] can be checked. */
  readonly checkable: readonly boolean[];
  /** The selection before the drag: rows leaving the range return to it. */
  readonly before: Selection<K>;
  /** True checks the range, false unchecks it (the first row's state decided). */
  readonly checks: boolean;
  /** Where the drag started and where the finger is now, as indices of [order]. */
  readonly from: number;
  readonly to: number;
  /** The selection the list shows now. */
  readonly selection: Selection<K>;
}

/** One step of a drag: the drag after it, and the keys whose check flipped. */
export interface DragStep<K> {
  readonly drag: DragSelect<K>;
  readonly changed: readonly K[];
}

/**
 * A drag that starts on row [from] of [order]: that row flips at once (it
 * decides the drag), or nothing starts when it can't be checked or is out of
 * range.
 */
export const startDragSelect = <K>(
  selection: Selection<K>,
  order: readonly K[],
  from: number,
  canCheck: (key: K) => boolean = () => true,
): DragStep<K> | null => {
  const key = order[from];
  if (key === undefined || !canCheck(key)) return null;
  const drag: DragSelect<K> = {
    order,
    checkable: order.map(canCheck),
    before: selection,
    checks: !selection.keys.has(key),
    from,
    to: from,
    selection,
  };
  return moveRange(drag, null, { low: from, high: from });
};

/**
 * The finger is over row [to] now (clamped to the list): rows newly inside
 * the range take the drag's state, rows that left it return to theirs before
 * the drag. Only rows whose check actually flips are reported; a step that
 * flips none keeps the same selection, uncopied.
 */
export const dragSelectTo = <K>(drag: DragSelect<K>, to: number): DragStep<K> => {
  const last = drag.order.length - 1;
  const target = Math.max(0, Math.min(last, Math.round(to)));
  if (target === drag.to) return { drag, changed: [] };
  return moveRange(
    { ...drag, to: target },
    span(drag.from, drag.to),
    span(drag.from, target),
    target < drag.to,
  );
};

/** What a "Select to here" leaves: the selection now, and the keys it checked. */
export interface SelectToHere<K> {
  readonly selection: Selection<K>;
  readonly changed: readonly K[];
}

/**
 * TalkBack's drag-select (decision 8): while selecting, a row's "Select to here" checks every row
 * from the last checked row to row [to] of [order] (the keys as the list shows them, after its
 * sort and its search), as a drag from that row would. It only adds: rows already checked stay
 * so. The last checked row is the one checked most recently that [order] still shows; with none
 * shown, only row [to] is checked. Rows that can't be checked are passed over, and on such a row
 * (or one out of [order]) nothing changes.
 */
export const selectToHere = <K>(
  selection: Selection<K>,
  order: readonly K[],
  to: number,
  canCheck: (key: K) => boolean = () => true,
): SelectToHere<K> => {
  const target = order[to];
  if (target === undefined || !canCheck(target)) return { selection, changed: [] };
  const at = new Map(order.map((key, index) => [key, index]));
  let from = to;
  // A selection remembers the order its keys were checked in: the last one shown anchors.
  for (const key of selection.keys) {
    const index = at.get(key);
    if (index !== undefined) from = index;
  }
  const drag: DragSelect<K> = {
    order,
    checkable: order.map(canCheck),
    before: selection,
    checks: true,
    from,
    to: from,
    selection,
  };
  const step = from === to ? moveRange(drag, null, { low: to, high: to }) : dragSelectTo(drag, to);
  return { selection: step.drag.selection, changed: step.changed };
};

/** The selection a finished drag leaves; empty means selection mode ends (as a last uncheck does). */
export const endDragSelect = <K>(drag: DragSelect<K>): Selection<K> =>
  drag.selection.keys instanceof DragKeys ? { keys: drag.selection.keys.whole() } : drag.selection;

const span = (a: number, b: number) => ({ low: Math.min(a, b), high: Math.max(a, b) });

/**
 * Moves the range from [was] (null before the first step) to [now], the
 * finger going [up] or down: only rows in one span and not the other change.
 * A row inside [now] takes the drag's state; one that left the range takes
 * its state before the drag.
 */
const moveRange = <K>(
  drag: DragSelect<K>,
  was: { readonly low: number; readonly high: number } | null,
  now: { readonly low: number; readonly high: number },
  up = false,
): DragStep<K> => {
  const inside = (index: number, within: typeof now | null): boolean =>
    within !== null && index >= within.low && index <= within.high;
  const lowest = Math.min(was?.low ?? now.low, now.low);
  const highest = Math.max(was?.high ?? now.high, now.high);
  // Both spans hold the start row, so they differ only at their ends: walk those, in the
  // finger's direction.
  const changes: number[] = [];
  for (let index = lowest; index <= highest; index += 1) {
    if (inside(index, was) === inside(index, now)) {
      // Past the start row's side of the shared part, jump to the far end.
      const shared = Math.min(was?.high ?? -1, now.high);
      if (index < shared) index = shared;
      continue;
    }
    changes.push(index);
  }
  if (up) changes.reverse();
  const before = drag.selection.keys;
  // The first flip starts the log over the selection before the drag; a drag stepped twice from
  // the same place starts its own.
  let log: DragLog<K> | null = null;
  let size = before.size;
  const changed: K[] = [];
  for (const index of changes) {
    if (!drag.checkable[index]) continue;
    const key = drag.order[index]!;
    const checked = inside(index, now) ? drag.checks : drag.before.keys.has(key);
    const last = log?.of.get(key)?.at(-1);
    if ((last === undefined ? before.has(key) : log!.flips[last]!.checked) === checked) continue;
    log ??=
      before instanceof DragKeys && before.length === before.log.flips.length
        ? before.log
        : {
            before: before instanceof DragKeys ? before.whole() : before,
            flips: [],
            of: new Map(),
          };
    const flips = log.of.get(key);
    if (flips === undefined) log.of.set(key, [log.flips.length]);
    else flips.push(log.flips.length);
    log.flips.push({ key, checked });
    size += checked ? 1 : -1;
    changed.push(key);
  }
  if (log === null) return { drag, changed };
  return {
    drag: { ...drag, selection: { keys: new DragKeys(log, log.flips.length, size) } },
    changed,
  };
};

/** Edge auto-scroll's feel (a gallery's drag-select): each zone is one row high. */
const EDGE_ROWS_PER_SECOND = 16;
/** Entering a zone scrolls at this share of its speed, reaching all of it over [EDGE_RAMP_MS]. */
const EDGE_RAMP_FROM = 0.35;
const EDGE_RAMP_MS = 1200;

/** The list a drag-select's edge auto-scroll runs in. */
export interface EdgeScroll {
  /** The list's visible height: from under the selection header to above the selection bar. */
  readonly height: number;
  /** A row's height: each edge zone is one row high, and full speed is 16 rows a second. */
  readonly row: number;
}

/**
 * Edge auto-scroll while a drag-select's finger is held near the list's top
 * or bottom edge: pixels per second, negative upwards, 0 outside the zones.
 * Each zone is one row high (a third of a list too short for that). Faster
 * the deeper the finger is in the zone (quadratic, so the zone's outer part
 * creeps and its edge runs), and faster the longer it stays: 35% of the
 * speed on entering, all of it after 1.2 s, at most 16 rows a second.
 * [y] is the finger's position in the list's own coordinates; a finger past
 * the edge (over the selection bar) counts as fully deep. The list runs it on
 * the UI thread every frame of a drag-select (#2415).
 */
export const edgeScrollSpeed = (y: number, heldMs: number, edges: EdgeScroll): number => {
  "worklet";
  const { height, row } = edges;
  if (!(row > 0) || !(height > 0)) return 0;
  const size = Math.min(row, height / 3);
  const topDepth = (size - y) / size;
  const bottomDepth = (y - (height - size)) / size;
  const depth = Math.max(topDepth, bottomDepth);
  if (!(depth > 0)) return 0;
  const deep = Math.min(1, depth);
  const ramp =
    EDGE_RAMP_FROM + (1 - EDGE_RAMP_FROM) * Math.min(1, Math.max(0, heldMs) / EDGE_RAMP_MS);
  const speed = row * EDGE_ROWS_PER_SECOND * deep * deep * ramp;
  return topDepth > 0 ? -speed : speed;
};

/** Where selection mode's floating chrome sits in the window, in dp: undefined while not drawn. */
export interface SelectionChromeEdges {
  /** The selection header's foot, wherever its heading wraps (font scale, pt-BR). */
  readonly headerBottom?: number | undefined;
  /** The selection bar's top edge. */
  readonly barTop?: number | undefined;
}

/**
 * How much of a drag-select list ([list]: its top and bottom in the window) the selection header
 * and bar cover, for the edge zones to start under the header and above the bar (spec #2404,
 * decision 5): each edge's overlap, 0 for chrome that doesn't reach the list, at most the list.
 */
export const coveredEdges = (
  list: { readonly top: number; readonly bottom: number },
  chrome: SelectionChromeEdges,
): { readonly top: number; readonly bottom: number } => {
  const height = Math.max(0, list.bottom - list.top);
  const within = (overlap: number) => Math.min(height, Math.max(0, overlap));
  return {
    top: chrome.headerBottom === undefined ? 0 : within(chrome.headerBottom - list.top),
    bottom: chrome.barTop === undefined ? 0 : within(list.bottom - chrome.barTop),
  };
};
