/**
 * Who added the playing song (docs/spec.md, Collaborative playlists): the same rule Up Next's
 * rows follow (Core's `queueEntryAdder` over the current entry, adders read with
 * `shuffleAdders`), so the player, the Queue's header and Up Next never disagree. No one
 * outside a collaborative playlist, or for a song lined up with Play Next or Add to Queue.
 */
import { currentEntry, type EntryAdder, type QueueEntry, type QueueState } from "@wave/core";
import { useMemo } from "react";

import { useQueueAdders } from "@/collaboration/queueAdders";
import { useQueueContext } from "@/playback/hooks";
import { queueState } from "@/playback/Queue";
import { useStoreSelector } from "@/lib/storeSelector";

const currentOf = (queue: QueueState): QueueEntry | undefined => currentEntry(queue) ?? undefined;

/**
 * The playing song's adder; undefined when it shows no one, or while [shown] is false (a
 * screen that never shows it reads nothing). Re-renders only when the playing entry, the
 * queue's context or the adders change.
 */
export const usePlayingAdder = (shown = true): EntryAdder | undefined => {
  const context = useQueueContext();
  const current = useStoreSelector(queueState, currentOf);
  const one = useMemo(() => (current === undefined ? [] : [current]), [current]);
  const adders = useQueueAdders(shown ? context : null, one);
  return current === undefined ? undefined : adders.byKey.get(current.key);
};
