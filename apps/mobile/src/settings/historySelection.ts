import { listeningHistorySongs } from "@wave/core";
import type { ListeningHistoryRow } from "@wave/client/db/listeningHistory";

import type { ActionItems, TrackItem } from "../playback/actionTargets.ts";

/**
 * What the selection bar acts on for the checked plays: Remove takes out every one of them, and
 * the other actions run on each song once (Core's `listeningHistorySongs`), the Library's song
 * while it has one, else its stream. A play whose song is gone can only be removed.
 */
export const historyTarget = (plays: readonly ListeningHistoryRow[]): ActionItems | null => {
  if (plays.length === 0) return null;
  const items = listeningHistorySongs(plays).map(({ song, streamedSong }): TrackItem =>
    song !== null ? { song } : { ytSong: streamedSong! },
  );
  return { kind: "track", items, plays: plays.map(({ id }) => id) };
};
