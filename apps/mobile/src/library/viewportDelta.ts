/**
 * What a native Playlists list (#2252) is sent: deltas, never its rows again. The list keeps
 * every row it was sent (`PlaylistViewportModel`), so each publication carries only the rows new
 * or changed, the order when it changed, and the mode and checks when they did, as typed
 * columns the native side converts off the UI thread. Core stays the judge of order, filtering,
 * swipes and actions: this only says what to show, and checks what comes back.
 */
import { nativeRowMenuPlan, type NativeMenuPlan, type NativeMenuRow } from "@wave/core";

/** A row's flags, packed as `PlaylistRowFlags` reads them. */
export const ROW_FLAGS = {
  playing: 1,
  starred: 2,
  downloaded: 4,
  explicit: 8,
  dimmed: 16,
  checkable: 32,
} as const;

export interface ViewportSwipe {
  readonly action: string;
  readonly label: string;
  readonly accessibilityLabel: string;
}

/**
 * One row as the list shows it. [menu] is its plan's rows (shared by rows alike), or null;
 * [releaseLabel] its own Release Date entry ("Released 4 Mar 2021"), or "" for the catalogue's.
 */
export interface ViewportRow {
  readonly id: number;
  readonly title: string;
  readonly detail: string;
  readonly description: string;
  readonly trailing: string;
  readonly covers: readonly string[];
  readonly flags: number;
  /** Percent, or -1. */
  readonly progress: number;
  readonly left: ViewportSwipe | null;
  readonly right: ViewportSwipe | null;
  readonly menu: readonly NativeMenuRow[] | null;
  readonly releaseLabel?: string | undefined;
}

/** The list's mode: what Find, Select, the layout and the theme change. */
export interface ViewportMode {
  readonly menuPrefix: string;
  readonly grid: boolean;
  readonly finding: boolean;
  readonly query: string;
  readonly reorderable: boolean;
  readonly delay: number;
  readonly moveUp: string;
  readonly moveDown: string;
  readonly ink: number;
  readonly secondary: number;
  readonly highlight: number;
  readonly danger: number;
  readonly surface: number;
  readonly hairline: number;
  readonly scrim: number;
  /** Where an unrestored list opens (dp): Find waits above the head. */
  readonly initialOffset: number;
  /** Offsets (dp) whose crossing the list reports at once. */
  readonly marks: readonly number[];
  /** The least the list's content is tall (dp), so Find's field can scroll away; 0 for none. */
  readonly minHeight?: number | undefined;
}

/** Rows as columns (`PlaylistRowsRecord`). */
export interface ViewportColumns {
  readonly ids: number[];
  readonly titles: string[];
  readonly details: string[];
  readonly descriptions: string[];
  readonly trailings: string[];
  readonly covers: (readonly string[])[];
  readonly flags: number[];
  readonly progress: number[];
  readonly left: number[];
  readonly right: number[];
  readonly menus: number[];
  readonly menuRevisions: number[];
  readonly releaseLabels: string[];
}

/** One delta (`PlaylistUpdateRecord`). */
export interface ViewportUpdate {
  readonly revision: number;
  readonly order: readonly number[] | null;
  readonly rows: ViewportColumns | null;
  readonly swipes: readonly ViewportSwipe[];
  readonly menus: readonly (readonly NativeMenuRow[])[];
  readonly mode: (ViewportMode & { readonly scope: string }) | null;
  readonly checks: boolean;
  readonly checked: readonly number[] | null;
  readonly restoreId: number | null;
  readonly restoreOffset: number | null;
}

/** Where a list was, as it reported it (pixels): restored on its return. */
export interface ViewportAnchor {
  readonly anchorId: number;
  readonly offset: number;
}

interface Sent {
  readonly row: ViewportRow;
  readonly menuKey: string;
  readonly menuRevision: number;
}

/** What the list was sent last: what the next delta is worked out against. */
export interface PublishedViewport {
  readonly revision: number;
  readonly session: string;
  /** Names the order and mode the rows' plans hold in: new with either. */
  readonly scope: string;
  readonly rows: ReadonlyMap<number, Sent>;
  readonly order: readonly number[];
  readonly positions: ReadonlyMap<number, number>;
  readonly mode: ViewportMode;
  readonly checked: ReadonlySet<number> | null;
}

const menuKeys = new WeakMap<readonly NativeMenuRow[], string>();
const menuKey = (menu: readonly NativeMenuRow[] | null): string => {
  if (menu === null) return "";
  let key = menuKeys.get(menu);
  if (key === undefined) {
    key = menu
      .map((row) => `${row.action}\u0001${row.label}\u0001${+row.destructive}${+row.enabled}`)
      .join("\u0002");
    menuKeys.set(menu, key);
  }
  return key;
};

const sameSwipe = (a: ViewportSwipe | null, b: ViewportSwipe | null): boolean =>
  a === b ||
  (a !== null &&
    b !== null &&
    a.action === b.action &&
    a.label === b.label &&
    a.accessibilityLabel === b.accessibilityLabel);

const sameCovers = (a: readonly string[], b: readonly string[]): boolean =>
  a === b || (a.length === b.length && a.every((path, at) => path === b[at]));

const sameRow = (a: ViewportRow, b: ViewportRow, key: string, bKey: string): boolean =>
  a === b ||
  (a.title === b.title &&
    a.detail === b.detail &&
    a.description === b.description &&
    a.trailing === b.trailing &&
    a.flags === b.flags &&
    a.progress === b.progress &&
    sameCovers(a.covers, b.covers) &&
    sameSwipe(a.left, b.left) &&
    sameSwipe(a.right, b.right) &&
    (a.releaseLabel ?? "") === (b.releaseLabel ?? "") &&
    key === bKey);

const sameOrder = (a: readonly number[], b: readonly number[]): boolean =>
  a === b || (a.length === b.length && a.every((id, at) => id === b[at]));

const sameMode = (a: ViewportMode, b: ViewportMode): boolean =>
  a === b ||
  (Object.keys(a) as (keyof ViewportMode)[]).every((key) =>
    key === "marks" ? sameOrder(a.marks, b.marks) : a[key] === b[key],
  );

const sameChecks = (a: ReadonlySet<number> | null, b: ReadonlySet<number> | null): boolean =>
  a === b || (a !== null && b !== null && a.size === b.size && [...a].every((id) => b.has(id)));

/**
 * The delta from [previous] (what the list was sent last; none for a new list) to [rows] in
 * that order, [mode] and [checked] (null when not selecting), with [restore] for a new list.
 * Null when nothing changed; [published] is then [previous] itself.
 */
export const nextViewportUpdate = (
  previous: PublishedViewport | undefined,
  {
    session,
    rows,
    mode,
    checked,
    restore,
  }: {
    readonly session: string;
    readonly rows: readonly ViewportRow[];
    readonly mode: ViewportMode;
    readonly checked: readonly number[] | null;
    readonly restore?: ViewportAnchor | null | undefined;
  },
): { readonly update: ViewportUpdate | null; readonly published: PublishedViewport } => {
  const revision = (previous?.revision ?? 0) + 1;
  const order = rows.map((row) => row.id);
  const orderChanged = previous === undefined || !sameOrder(previous.order, order);
  const checks = checked === null ? null : new Set(checked);
  const checksChanged =
    previous === undefined ? checks !== null : !sameChecks(previous.checked, checks);
  const selecting = checks !== null;
  const wasSelecting = previous?.checked != null;
  const scopeChanged =
    previous === undefined ||
    orderChanged ||
    previous.session !== session ||
    previous.mode.finding !== mode.finding ||
    previous.mode.reorderable !== mode.reorderable ||
    wasSelecting !== selecting;
  const scope = scopeChanged ? `${session}.${revision}` : previous.scope;
  const modeChanged = previous === undefined || scopeChanged || !sameMode(previous.mode, mode);

  const sent = new Map(previous?.rows ?? []);
  const changed: Sent[] = [];
  for (const row of rows) {
    const key = menuKey(row.menu);
    const before = sent.get(row.id);
    if (before !== undefined && sameRow(before.row, row, before.menuKey, key)) continue;
    const keepsPlan =
      before !== undefined &&
      before.menuKey === key &&
      before.row.title === row.title &&
      (before.row.releaseLabel ?? "") === (row.releaseLabel ?? "");
    const next = { row, menuKey: key, menuRevision: keepsPlan ? before.menuRevision : revision };
    sent.set(row.id, next);
    changed.push(next);
  }

  if (
    previous !== undefined &&
    !orderChanged &&
    !modeChanged &&
    !checksChanged &&
    changed.length === 0
  )
    return { update: null, published: previous };

  const swipes: ViewportSwipe[] = [];
  const swipeAt = new Map<string, number>();
  const swipeIndex = (swipe: ViewportSwipe | null): number => {
    if (swipe === null) return -1;
    const key = `${swipe.action}\u0001${swipe.label}\u0001${swipe.accessibilityLabel}`;
    let at = swipeAt.get(key);
    if (at === undefined) {
      at = swipes.push(swipe) - 1;
      swipeAt.set(key, at);
    }
    return at;
  };
  const menus: (readonly NativeMenuRow[])[] = [];
  const menuAt = new Map<string, number>();
  const menuIndex = (menu: readonly NativeMenuRow[] | null, key: string): number => {
    if (menu === null) return -1;
    let at = menuAt.get(key);
    if (at === undefined) {
      at = menus.push(menu) - 1;
      menuAt.set(key, at);
    }
    return at;
  };
  const columns: ViewportColumns | null =
    changed.length === 0
      ? null
      : {
          ids: [],
          titles: [],
          details: [],
          descriptions: [],
          trailings: [],
          covers: [],
          flags: [],
          progress: [],
          left: [],
          right: [],
          menus: [],
          menuRevisions: [],
          releaseLabels: [],
        };
  if (columns !== null)
    for (const { row, menuKey: key, menuRevision } of changed) {
      columns.ids.push(row.id);
      columns.titles.push(row.title);
      columns.details.push(row.detail);
      columns.descriptions.push(row.description);
      columns.trailings.push(row.trailing);
      columns.covers.push(row.covers);
      columns.flags.push(row.flags);
      columns.progress.push(row.progress);
      columns.left.push(swipeIndex(row.left));
      columns.right.push(swipeIndex(row.right));
      columns.menus.push(menuIndex(row.menu, key));
      columns.menuRevisions.push(menuRevision);
      columns.releaseLabels.push(row.releaseLabel ?? "");
    }

  const published: PublishedViewport = {
    revision,
    session,
    scope,
    rows: sent,
    order: orderChanged ? order : (previous?.order ?? order),
    positions:
      orderChanged || previous === undefined
        ? new Map(order.map((id, at) => [id, at]))
        : previous.positions,
    mode,
    checked: checks,
  };
  return {
    published,
    update: {
      revision,
      order: orderChanged ? order : null,
      rows: columns,
      swipes,
      menus,
      mode: modeChanged ? { ...mode, minHeight: mode.minHeight ?? 0, scope } : null,
      checks: checksChanged,
      checked: checksChanged && checks !== null ? [...checks] : null,
      restoreId: previous === undefined && restore ? restore.anchorId : null,
      restoreOffset: previous === undefined && restore ? restore.offset : null,
    },
  };
};

/**
 * The plan row [id]'s hold shows, as the native host builds it from what it was sent (Core's
 * `nativeRowMenuPlan`): a command naming another is refused. Undefined for a row not shown or
 * without its menu yet.
 */
export const viewportRowPlan = (
  published: PublishedViewport,
  id: number,
): NativeMenuPlan | undefined => {
  const position = published.positions.get(id);
  const sent = published.rows.get(id);
  if (position === undefined || sent === undefined || sent.row.menu === null) return undefined;
  const { mode } = published;
  const movable = mode.reorderable && !mode.finding && published.checked === null;
  const label = sent.row.releaseLabel ?? "";
  return nativeRowMenuPlan({
    item: `${mode.menuPrefix}:${id}@${published.scope}`,
    revision: sent.menuRevision,
    title: sent.row.title,
    // A row's Release Date says its own date, as the native host draws it.
    rows:
      label === ""
        ? sent.row.menu
        : sent.row.menu.map((row) => (row.action === "releaseDate" ? { ...row, label } : row)),
    moves: {
      up: movable && position > 0 && mode.moveUp !== "" ? mode.moveUp : undefined,
      down:
        movable && position < published.order.length - 1 && mode.moveDown !== ""
          ? mode.moveDown
          : undefined,
    },
  });
};
