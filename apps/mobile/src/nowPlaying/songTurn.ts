import type { ProgressBarDirection, QueueState } from "@wave/core";

interface Queue extends Pick<QueueState, "index" | "repeat"> {
  readonly entries: readonly { readonly key: string }[];
}

/** The entry the progress bar shows, and what its two sources last said. */
export interface SongTurn {
  readonly song: string | null;
  readonly entryKey: string | null;
  readonly itemId: string | null;
}

const playingKey = (queue: Queue): string | null => queue.entries[queue.index]?.key ?? null;

export const firstSongTurn = (queue: Queue, itemId: string | null): SongTurn => {
  const entryKey = playingKey(queue);
  return { song: entryKey, entryKey, itemId };
};

const directionTo = (queue: Queue, from: string | null, to: string): ProgressBarDirection => {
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
 * Which way the playing song turned, or null while it stays. A skip reaches the queue first and the
 * player after; a song that ends, or a skip from the notification, the other way round. Whichever
 * speaks first turns the bar, once.
 */
export const nextSongTurn = (
  before: SongTurn,
  queue: Queue,
  itemId: string | null,
): { readonly state: SongTurn; readonly direction: ProgressBarDirection | null } => {
  const entryKey = playingKey(queue);
  const playerLeads = before.itemId === before.entryKey && itemId !== before.itemId;
  const song =
    entryKey !== before.entryKey ? entryKey : playerLeads && itemId !== null ? itemId : before.song;
  return {
    state: { song, entryKey, itemId },
    direction: song === null || song === before.song ? null : directionTo(queue, before.song, song),
  };
};
