/**
 * The plan a native long-press menu draws (Android's one Activity-window menu host, #2251):
 * every entry of an item's menu as Core planned it, labelled from the catalogue, published
 * ahead of input with a revision, so the native sheet opens on the UI thread without asking
 * JavaScript and each tap names the revision it was drawn from. Which entries exist is still
 * `itemActions` (and `menuLayout`'s play actions); this module only freezes them for the host.
 */

import { isDestructiveAction, type ItemAction } from "./itemActions.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import type { PlayAction } from "./menuLayout.ts";

/** The most rows a native menu holds: its host recycles this many rows and no more. */
export const NATIVE_MENU_ROWS = 32;

/** One entry offered to the plan, in the order the menu shows it. */
export interface NativeMenuEntry {
  /** An item action or play action (labelled from the catalogue), or the caller's own (Move Up). */
  readonly action: string;
  /** The label, when the entry's own differs from the catalogue's (Release Date's dated one). */
  readonly label?: string | undefined;
  /** Only for an entry that is no item action: item actions are destructive as Core says. */
  readonly destructive?: boolean | undefined;
  /** A reserved slot still waiting for what it reads (#1644): drawn, not tappable. */
  readonly waiting?: boolean | undefined;
}

/** One row of the native sheet. */
export interface NativeMenuRow {
  readonly action: string;
  readonly label: string;
  /** Deletes something for good: drawn in the destructive colour. */
  readonly destructive: boolean;
  /** False for a waiting entry: shown in place, never focusable or tappable. */
  readonly enabled: boolean;
}

/** What the native host draws for one item, and the revision every tap on it must name. */
export interface NativeMenuPlan {
  /** The item's identity: opaque to the host, unique per mounted target. */
  readonly item: string;
  /** Grows with every change of the plan published for a target, never reused. */
  readonly revision: number;
  /** The sheet's heading. */
  readonly title: string;
  readonly rows: readonly NativeMenuRow[];
}

/** A tap the native host sends back: the action, on the plan revision it was drawn from. */
export interface NativeMenuCommand {
  readonly item: string;
  readonly revision: number;
  readonly action: string;
  /** The native gesture's sequence number: each one runs at most once. */
  readonly gesture: number;
}

const catalogueLabel = (language: AppLanguage, action: string): string | undefined => {
  const { labels, playLabels } = catalogueOf(language).itemActions;
  if (Object.hasOwn(labels, action)) return labels[action as ItemAction];
  if (Object.hasOwn(playLabels, action)) return playLabels[action as PlayAction];
  return undefined;
};

const isItemAction = (language: AppLanguage, action: string): action is ItemAction =>
  Object.hasOwn(catalogueOf(language).itemActions.labels, action);

const sameRows = (a: readonly NativeMenuRow[], b: readonly NativeMenuRow[]): boolean =>
  a.length === b.length &&
  a.every(
    (row, at) =>
      row.action === b[at]?.action &&
      row.label === b[at]?.label &&
      row.destructive === b[at]?.destructive &&
      row.enabled === b[at]?.enabled,
  );

/**
 * The rows [entries] stand for, labelled from [language]'s catalogue: entries without a label,
 * repeated actions and rows past `NATIVE_MENU_ROWS` are left out. A native list publishes each
 * distinct menu of its rows once, as these rows, and every row names the one it shows (#2252).
 */
export const nativeMenuRows = (
  entries: readonly NativeMenuEntry[],
  language: AppLanguage,
): readonly NativeMenuRow[] => {
  const seen = new Set<string>();
  const rows: NativeMenuRow[] = [];
  for (const entry of entries) {
    if (rows.length === NATIVE_MENU_ROWS) break;
    const label = (entry.label ?? catalogueLabel(language, entry.action))?.trim();
    if (label === undefined || label === "" || entry.action === "" || seen.has(entry.action))
      continue;
    seen.add(entry.action);
    rows.push({
      action: entry.action,
      label,
      destructive: isItemAction(language, entry.action)
        ? isDestructiveAction(entry.action)
        : entry.destructive === true,
      enabled: entry.waiting !== true,
    });
  }
  return rows;
};

/**
 * [item]'s plan from [entries], published after [previous] (the plan this target published
 * last): [previous] itself while nothing changed, so its revision holds, else the next revision.
 * Entries without a label, repeated actions and rows past `NATIVE_MENU_ROWS` are left out.
 */
export const nativeMenuPlan = (
  previous: NativeMenuPlan | undefined,
  {
    item,
    title,
    entries,
    language,
  }: {
    readonly item: string;
    readonly title: string;
    readonly entries: readonly NativeMenuEntry[];
    readonly language: AppLanguage;
  },
): NativeMenuPlan => {
  const rows = nativeMenuRows(entries, language);
  if (
    previous !== undefined &&
    previous.item === item &&
    previous.title === title &&
    sameRows(previous.rows, rows)
  )
    return previous;
  return { item, revision: (previous?.revision ?? 0) + 1, title, rows };
};

/**
 * One row's plan in a native list (#2252): its list's shared [rows] (`nativeMenuRows`) under the
 * row's own [item] and [title], then Move Up and Move Down where [moves] labels them (the list
 * is arranged by hand and the row isn't first, or last), within `NATIVE_MENU_ROWS`. The list
 * and the native host build it alike, so it isn't sent per row: [revision] is the row's, grown by
 * its list whenever the row's title or rows change, and [item] names the order its moves hold in.
 */
export const nativeRowMenuPlan = ({
  item,
  revision,
  title,
  rows,
  moves,
}: {
  readonly item: string;
  readonly revision: number;
  readonly title: string;
  readonly rows: readonly NativeMenuRow[];
  readonly moves: { readonly up?: string | undefined; readonly down?: string | undefined };
}): NativeMenuPlan => {
  const moveRows: NativeMenuRow[] = [];
  if (moves.up !== undefined) moveRows.push(moveRow("moveUp", moves.up));
  if (moves.down !== undefined) moveRows.push(moveRow("moveDown", moves.down));
  const all = [
    ...rows,
    ...moveRows.filter((move) => !rows.some((row) => row.action === move.action)),
  ];
  return { item, revision, title, rows: all.slice(0, NATIVE_MENU_ROWS) };
};

const moveRow = (action: string, label: string): NativeMenuRow => ({
  action,
  label,
  destructive: false,
  enabled: true,
});

/**
 * Whether [command] may run against [plan], the target's current plan, after the gesture
 * [lastGesture] ran: the same item and revision, an enabled row of it, and a newer gesture.
 * A stale or superseded revision, a waiting row and a repeated tap are refused.
 */
export const acceptsNativeMenuCommand = (
  plan: NativeMenuPlan | undefined,
  lastGesture: number,
  command: NativeMenuCommand,
): boolean =>
  plan !== undefined &&
  command.item === plan.item &&
  command.revision === plan.revision &&
  Number.isSafeInteger(command.gesture) &&
  command.gesture > lastGesture &&
  plan.rows.some((row) => row.action === command.action && row.enabled);
