import { selectToHere, type Selection } from "@wave/core";
import type { AccessibilityActionInfo } from "react-native";

import { currentSelection } from "./selection";

/** A song row's TalkBack action while its list selects (decision 8). */
export const SELECT_TO_HERE = "selectToHere";

/**
 * [listed] (a row's other TalkBack actions) with "Select to here" ([label]) after them, or as
 * they are when [label] is undefined (the list isn't selecting, or the row can't be checked).
 */
export const withSelectToHere = (
  listed: readonly AccessibilityActionInfo[],
  label: string | undefined,
): readonly AccessibilityActionInfo[] =>
  label === undefined ? listed : [...listed, { name: SELECT_TO_HERE, label }];

/**
 * TalkBack's drag-select on [item]'s row: checks from the last checked row to it, in [rows]'
 * order (the list as it shows now: its sort, its search), as a drag would (Core's
 * `selectToHere`), and shows the new selection with [set]. Returns how many are checked now,
 * for TalkBack to say.
 */
export function selectToHereIn<T>({
  rows,
  keyOf,
  canCheck,
  item,
  set,
}: {
  readonly rows: readonly T[];
  readonly keyOf: (item: T) => string;
  readonly canCheck?: ((item: T) => boolean) | undefined;
  readonly item: T;
  readonly set: (selection: Selection<string>) => void;
}): number {
  const order = rows.map(keyOf);
  const items = canCheck === undefined ? null : new Map(rows.map((row) => [keyOf(row), row]));
  const step = selectToHere(
    currentSelection(),
    order,
    order.indexOf(keyOf(item)),
    items === null || canCheck === undefined ? undefined : (key) => canCheck(items.get(key)!),
  );
  if (step.changed.length > 0) set(step.selection);
  return step.selection.keys.size;
}
