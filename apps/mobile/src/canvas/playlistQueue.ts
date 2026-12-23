import { currentEntry, savedQueueState } from "@wave/core";
import type { PlaylistEntryRow } from "@wave/client";

import { waitForControl } from "./waitFor";

/** The app puts the saved queue back after its first screen: until then no song reads as playing. */
export const queueRestored = async (): Promise<void> => {
  const saved = (await import("./player")).savedQueue();
  if (saved === null || savedQueueState(saved) === null) return;
  const { queueState } = await import("@/playback/Queue");
  await waitForControl(() => currentEntry(queueState.get()), "The saved queue");
};

/**
 * Has the queue play playlist [playlistId]'s Library songs from the [start]th. The canvas's player
 * holds its saved queue: this one is set as a play sets it, each entry keeping its place in the
 * playlist.
 */
export const queuePlaylist = async (
  playlistId: number,
  items: readonly PlaylistEntryRow[],
  start: number,
): Promise<void> => {
  const { queueState } = await import("@/playback/Queue");
  const entries = items.flatMap((entry, index) =>
    entry.source === "library"
      ? [
          {
            key: `canvas-${index}`,
            trackId: String(entry.track.id),
            contextIndex: index,
            itemId: entry.itemId,
          },
        ]
      : [],
  );
  queueState.set({
    ...queueState.get(),
    context: { kind: "playlist", id: String(playlistId) },
    entries,
    index: Math.min(start, entries.length - 1),
    nextKey: entries.length,
  });
};
