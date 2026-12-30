import { playsOnInPlace, type ProgressBarDirection, type QueueState } from "@wave/core";

/** The entry the progress bar shows, and what its two sources last said. */
export interface SongTurn {
  readonly song: string | null;
  readonly entryKey: string | null;
  readonly itemId: string | null;
  readonly queue: QueueState;
}

/** Which way the bar goes to another song, or "stay" for the same one from another file. */
export type SongTurned = ProgressBarDirection | "stay";

const playingKey = (queue: QueueState): string | null => queue.entries[queue.index]?.key ?? null;

export const firstSongTurn = (queue: QueueState, itemId: string | null): SongTurn => {
  const entryKey = playingKey(queue);
  return { song: entryKey, entryKey, itemId, queue };
};

const directionTo = (queue: QueueState, from: string | null, to: string): ProgressBarDirection => {
  const place = (key: string | null) => queue.entries.findIndex((entry) => entry.key === key);
  const before = place(from);
  if (before < 0) return 1;
  const moved = place(to) - before;
  const round = queue.entries.length - 1;
  // Repeat all goes round: from the last song to the first is still forward.
  if (queue.repeat === "all" && round > 1 && Math.abs(moved) === round) return moved < 0 ? 1 : -1;
  return moved < 0 ? -1 : 1;
};

/**
 * How the playing song turned, or null for nothing. A skip reaches the queue first and the
 * player after; a song that ends, or a skip from the notification, the other way round. Whichever
 * speaks first turns the bar, once.
 */
export const nextSongTurn = (
  before: SongTurn,
  queue: QueueState,
  itemId: string | null,
): { readonly state: SongTurn; readonly turned: SongTurned | null } => {
  const entryKey = playingKey(queue);
  const playerLeads = before.itemId === before.entryKey && itemId !== before.itemId;
  const song =
    entryKey !== before.entryKey ? entryKey : playerLeads && itemId !== null ? itemId : before.song;
  const turned =
    song === null || song === before.song
      ? null
      : song === entryKey && playsOnInPlace(before.queue, queue)
        ? "stay"
        : directionTo(queue, before.song, song);
  return { state: { song, entryKey, itemId, queue }, turned };
};
