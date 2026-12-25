import {
  canFixSong,
  type ActionItem,
  type FavoriteEntry,
  type SongListRowSource,
  type SongRowState,
} from "@wave/core";
import type { FavoriteRow, SongRow, SongSummary } from "@wave/client";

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
  /**
   * The row is a play in Listening History (#2673): it swipes left to be removed, and right as
   * [song]'s own row does (null once the song is gone). One with nothing to play swipes too.
   */
  readonly play?: { readonly song: SongListEntry | null };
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

/**
 * A row of a list that holds songs alone (Library › Songs, a genre's songs, Favorites): the song
 * card's cover, with the credit alone on its second line and the kind still spoken (the
 * exception in Kind cards).
 */
export const SINGLE_KIND_SONG_CARD = {
  leading: { kind: "cover" },
  kindLine: "spoken",
} as const satisfies SongRowState;

/** A genre's row whose genre is only probable for the song (#2813). */
const PROBABLE_GENRE_SONG_CARD = {
  ...SINGLE_KIND_SONG_CARD,
  probableGenre: true,
} as const satisfies SongRowState;

/** A Library › Songs or genre row, read from the songs' summaries; [probable] as its genre is. */
export const songsListEntry = (
  id: number,
  song: SongSummary | undefined,
  probable = false,
): SongListEntry =>
  song === undefined
    ? {
        source: { kind: "loading", key: String(id) },
      }
    : {
        source: { kind: "librarySummary", song },
        state: probable ? PROBABLE_GENRE_SONG_CARD : SINGLE_KIND_SONG_CARD,
        facts: {
          missing: !song.hasFile,
          albumId: song.albumId,
          artistIds: [song.artistId],
          fixable: song.fixable,
        },
      };

/**
 * A favorite's row: a Library song as the Library shows it (missing songs
 * dimmed, as ever), one without a file as a playlist's YT Music entry
 * (streamed; dimmed and still while it can't play: YT Music off, offline),
 * an unsearched one as any song, an unavailable one dimmed.
 */
export const favoriteRow = (entry: FavoriteEntry<FavoriteRow>): SongListEntry => {
  switch (entry.source) {
    case "library":
      return librarySongEntry(entry.track, SINGLE_KIND_SONG_CARD);
    case "stream":
      return {
        source: { kind: "ytMusic", song: entry.song },
        state: SINGLE_KIND_SONG_CARD,
        facts: { streamed: true, favorite: true },
        gated: true,
      };
    case "unsearched":
      return {
        source: { kind: "unsearched", song: entry.song },
        state: SINGLE_KIND_SONG_CARD,
        facts: {
          streamed: true,
          unsearched: true,
          artistNames: entry.song.artists,
          favorite: true,
        },
      };
    case "unavailable":
      return { source: { kind: "unavailable", song: entry.song }, state: SINGLE_KIND_SONG_CARD };
  }
};
