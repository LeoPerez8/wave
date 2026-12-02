/**
 * What a playlist's long-press menu reads before it opens (#1641): the playlist once, its Library
 * songs taken from those entries (for Fix Songs, while online lookups are on), and whether its
 * Graveyard shows anything, an existence check rather than a read of every removed row.
 */
import type { PlaylistEntryRow, SongRow } from "@wave/client";

interface Reads {
  /** The playlist's entries (one "open the playlist" read, or none when it's held), null unread. */
  readonly entries: (id: number) => Promise<readonly PlaylistEntryRow[] | null>;
  readonly hasGraveyard: (id: number) => Promise<boolean>;
}

export interface PlaylistMenuReads {
  readonly entries: readonly PlaylistEntryRow[];
  /** Its Library songs, missing ones included; undefined when the menu reads none. */
  readonly songs: readonly SongRow[] | undefined;
  readonly graveyard: boolean;
}

const NO_ENTRIES: readonly PlaylistEntryRow[] = [];

/** A playlist's Library songs, in its order: a YT Music or unsearched entry has no file. */
export const librarySongsOf = (entries: readonly PlaylistEntryRow[]): readonly SongRow[] =>
  entries.flatMap((entry) => (entry.source === "library" ? [entry.track] : []));

/** Playlist [id]'s menu reads, with its songs when [withSongs] (a menu that may offer Fix Songs). */
export const readPlaylistMenu = async (
  id: number,
  withSongs: boolean,
  reads: Reads,
): Promise<PlaylistMenuReads> => {
  const [entries, graveyard] = await Promise.all([
    reads.entries(id).catch(() => null),
    reads.hasGraveyard(id).catch(() => false),
  ]);
  // A playlist that couldn't be read has no songs to judge Fix Songs by: none, not an empty list.
  return {
    entries: entries ?? NO_ENTRIES,
    songs: withSongs && entries !== null ? librarySongsOf(entries) : undefined,
    graveyard,
  };
};
