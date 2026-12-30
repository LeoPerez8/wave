import { currentEntry, type QueueState } from "@wave/core";

/** What plays and what comes after it, as the queue and the player last said. */
export interface QueueTurn {
  readonly queueKey: string | null;
  readonly itemId: string | null;
  /** The entry playing, by whichever of the two said so first. */
  readonly key: string | null;
  readonly next: string | null;
}

/**
 * Follows the song playing through [queue] and the player's [itemId], which hear of a change one
 * after the other, in either order. [rises] says the first song of Up Next has just started.
 */
export const queueTurn = (
  was: QueueTurn | null,
  queue: QueueState,
  itemId: string | null,
): { readonly now: QueueTurn; readonly rises: boolean } => {
  const queueKey = currentEntry(queue)?.key ?? null;
  const key =
    was === null || was.queueKey !== queueKey
      ? queueKey
      : // The player went on by itself. Any other news from it is it catching up with the queue.
        was.itemId !== itemId && itemId !== null && itemId === was.next
        ? itemId
        : was.key;
  const at = queue.entries.findIndex((entry) => entry.key === key);
  const next = at < 0 ? null : (queue.entries[at + 1]?.key ?? null);
  return {
    now: { queueKey, itemId, key, next },
    rises: was !== null && key !== null && key !== was.key && key === was.next,
  };
};
