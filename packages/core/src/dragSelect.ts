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
export const endDragSelect = <K>(drag: DragSelect<K>): Selection<K> => drag.selection;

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
  // The selection is copied (thousands of keys) only once a row actually flips.
  let keys: Set<K> | null = null;
  const changed: K[] = [];
  for (const index of changes) {
    if (!drag.checkable[index]) continue;
    const key = drag.order[index]!;
    const checked = inside(index, now) ? drag.checks : drag.before.keys.has(key);
    if ((keys ?? before).has(key) === checked) continue;
    keys ??= new Set(before);
    if (checked) keys.add(key);
    else keys.delete(key);
    changed.push(key);
  }
  if (keys === null) return { drag, changed };
  return { drag: { ...drag, selection: { keys } }, changed };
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
