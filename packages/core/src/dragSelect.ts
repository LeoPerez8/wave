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

/** One step of a drag: the drag after it, and the keys whose check flipped (a haptic each). */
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
 * the drag. Only rows whose check actually flips are reported, so a haptic
 * plays once per row changed.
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
  const keys = new Set(drag.selection.keys);
  const changed: K[] = [];
  const apply = (index: number): void => {
    if (!drag.checkable[index]) return;
    const key = drag.order[index]!;
    const checked = index >= now.low && index <= now.high ? drag.checks : drag.before.keys.has(key);
    if (keys.has(key) === checked) return;
    if (checked) keys.add(key);
    else keys.delete(key);
    changed.push(key);
  };
  const inside = (index: number, within: typeof now | null): boolean =>
    within !== null && index >= within.low && index <= within.high;
  const lowest = Math.min(was?.low ?? now.low, now.low);
  const highest = Math.max(was?.high ?? now.high, now.high);
  // Both spans hold the start row, so they differ only at their ends: walk those, in the
  // finger's direction, so haptics follow it.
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
  for (const index of changes) apply(index);
  if (changed.length === 0) return { drag, changed };
  return { drag: { ...drag, selection: { keys } }, changed };
};

/**
 * Edge auto-scroll while a drag-select's finger is held near the list's top
 * or bottom edge: pixels per second, negative upwards, 0 outside the zones.
 * Faster the deeper the finger is in the zone (quadratic, so the zone's outer
 * part creeps and its edge runs), and faster still the longer it stays
 * (a ramp to full speed over [rampMs]), as a gallery's drag-select does.
 * [y] is the finger's position in the list's own coordinates; a finger past
 * the edge (over the selection bar) counts as fully deep.
 */
export interface EdgeScroll {
  /** The list's visible height. */
  readonly height: number;
  /** Each zone's height (top and bottom). */
  readonly zone: number;
  /** The speed at the very edge, after the ramp (px/s). */
  readonly maxSpeed: number;
  /** The speed when the finger has just entered the zone, before the ramp (fraction of full). */
  readonly rampFrom?: number;
  /** How long the finger must stay in a zone to reach full speed (ms). */
  readonly rampMs?: number;
}

export const edgeScrollSpeed = (y: number, heldMs: number, edges: EdgeScroll): number => {
  const { height, zone, maxSpeed, rampFrom = 0.35, rampMs = 1200 } = edges;
  if (zone <= 0 || height <= 0) return 0;
  const size = Math.min(zone, height / 3);
  const topDepth = (size - y) / size;
  const bottomDepth = (y - (height - size)) / size;
  const depth = Math.max(topDepth, bottomDepth);
  if (depth <= 0) return 0;
  const deep = Math.min(1, depth);
  const ramp = rampFrom + (1 - rampFrom) * Math.min(1, Math.max(0, heldMs) / rampMs);
  const speed = maxSpeed * deep * deep * ramp;
  return topDepth > 0 ? -speed : speed;
};
