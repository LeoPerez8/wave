import { canFixSong, type ActionItem, type SongListRowSource, type SongRowState } from "@wave/core";
import type { SongRow, SongSummary } from "@wave/client";

export interface SongListEntry {
  readonly source: SongListRowSource;
  readonly state?: SongRowState;
  /** Metadata already read by the screen; menu construction waits for an action. */
  readonly facts?: ActionItem;
  /**
   * A stream in a ranking (Stats, Home's Most played) or Favorites: dimmed,
   * its tap doing nothing, while it can't play (YT Music off, the phone
   * offline, or it refused this session).
   */
  readonly gated?: boolean;
}

export const librarySongEntry = (song: SongRow, state?: SongRowState): SongListEntry => ({
  source: { kind: "library", song },
  state,
  facts: {
    missing: song.path === null,
    albumId: song.albumId,
    artistIds: song.artistIds,
    fixable: canFixSong(song),
  },
});

const summaryEntry = (
  id: number,
  song: SongSummary | undefined,
  kindLine: NonNullable<SongRowState["kindLine"]>,
): SongListEntry =>
  song === undefined
    ? {
        source: { kind: "loading", key: String(id) },
      }
    : {
        source: { kind: "librarySummary", song },
        state: { leading: { kind: "cover" }, kindLine },
        facts: {
          missing: !song.hasFile,
          albumId: song.albumId,
          artistIds: [song.artistId],
          fixable: song.fixable,
        },
      };

/** A genre's song: the song card's row, "Song · <artist>". */
export const summarySongEntry = (id: number, song: SongSummary | undefined): SongListEntry =>
  summaryEntry(id, song, true);

/**
 * A Library › Songs row: the song card's row with the credit alone on its second line, the kind
 * still spoken (the exception in Kind cards).
 */
export const songsListEntry = (id: number, song: SongSummary | undefined): SongListEntry =>
  summaryEntry(id, song, "spoken");
