import { currentEntry, type QueueState } from "@wave/core";
import { useState } from "react";

/**
 * Whether the rows the Queue draws change places from [before] to [after] by more than what was
 * added or dragged: another song plays, or songs left Up Next or came back to it by Undo.
 */
const changesPlaces = (before: QueueState, after: QueueState): boolean => {
  const from = currentEntry(before)?.key;
  // Nothing was playing: the list had nothing to take a picture of.
  if (from === undefined) return false;
  if (from !== currentEntry(after)?.key) return true;
  if (before.entries === after.entries) return false;
  const old = new Set(before.entries.map((entry) => entry.key));
  let stayed = 0;
  for (const { key } of after.entries)
    if (old.has(key)) stayed++;
    else if (Number(key) < before.nextKey) return true;
  return stayed < old.size;
};

/**
 * The queue the list draws, with a count ([orders]) of the changes it makes under a picture of
 * itself (`useCoveredOrder`, #3358): a reshuffle, and what `changesPlaces`. Scrolls, rows and
 * fades timed to land together did not on a busy phone, so the list does them all out of sight.
 */
export function useQueueChanges(queue: QueueState, reshuffles: number) {
  const [shown, setShown] = useState({ queue, reshuffles, orders: 0 });
  if (shown.queue === queue && shown.reshuffles === reshuffles) return shown;
  const covered = shown.reshuffles !== reshuffles || changesPlaces(shown.queue, queue);
  const next = { queue, reshuffles, orders: shown.orders + (covered ? 1 : 0) };
  setShown(next);
  return next;
}
