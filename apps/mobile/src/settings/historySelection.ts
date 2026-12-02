import { listeningHistorySongs } from "@wave/core";
import type { ListeningHistoryRow } from "@wave/client/db/listeningHistory";

import type { ActionItems, TrackItem } from "../playback/actionTargets.ts";

/** A play can be checked unless its song left with no stream: it has nothing to act on. */
export const historyCheckable = (play: ListeningHistoryRow): boolean =>
  play.song !== null || play.streamedSong !== null;

/**
 * What the selection bar acts on for the checked plays: each song once
 * (Core's `listeningHistorySongs`), the Library's song while it has one, else
 * its stream. Null when no checked play has a song.
 */
export const historyTarget = (plays: readonly ListeningHistoryRow[]): ActionItems | null => {
  const items = listeningHistorySongs(plays).map(({ song, streamedSong }): TrackItem =>
    song !== null ? { song } : { ytSong: streamedSong! },
  );
  return items.length === 0 ? null : { kind: "track", items };
};
