/**
 * What a playlist's long-press menu reads (#1644). It opens from a few facts read at once
 * (whether its Graveyard shows anything and whether it holds anything to download, or is all
 * downloaded, an indexed read each), never from its entries. After its first frame it opens the
 * playlist once, for the entries its reserved slots settle to: its download entries, and its Library songs for Fix
 * Songs while online lookups are on.
 */
import type { PlaylistEntryRow, SongRow } from "@wave/client";

export interface PlaylistMenuFacts {
  readonly graveyard: boolean;
  /** It holds YT Music or unsearched entries: its download entries have a reserved row. */
  readonly downloadable: boolean;
  /** All of it is downloaded: its Remove Downloads has a reserved row. */
  readonly allDownloaded: boolean;
}

export interface PlaylistMenuSlots {
  readonly entries: readonly PlaylistEntryRow[];
  /** Its Library songs, missing ones included; undefined when the menu reads none. */
  readonly songs: readonly SongRow[] | undefined;
}

const NO_ENTRIES: readonly PlaylistEntryRow[] = [];
const NO_SONGS: readonly SongRow[] = [];
const NO_FACTS: PlaylistMenuFacts = { graveyard: false, downloadable: false, allDownloaded: false };

/** A playlist's Library songs, in its order: a YT Music or unsearched entry has no file. */
export const librarySongsOf = (entries: readonly PlaylistEntryRow[]): readonly SongRow[] =>
  entries.flatMap((entry) => (entry.source === "library" ? [entry.track] : []));

/** Playlist [id]'s menu facts, read as it opens: none when they can't be read. */
export const readPlaylistMenuFacts = (
  id: number,
  reads: { readonly facts: (id: number) => Promise<PlaylistMenuFacts> },
): Promise<PlaylistMenuFacts> => reads.facts(id).catch(() => NO_FACTS);

/**
 * What playlist [id]'s reserved slots settle to, read after its first frame: its entries
 * (one "open the playlist" read, or none when it's held), with its songs when [withSongs].
 * A playlist that can't be read settles them empty.
 */
export const readPlaylistMenuSlots = async (
  id: number,
  withSongs: boolean,
  reads: {
    readonly entries: (id: number) => Promise<readonly PlaylistEntryRow[] | null>;
  },
): Promise<PlaylistMenuSlots> => {
  const entries = await reads.entries(id).catch(() => null);
  return {
    entries: entries ?? NO_ENTRIES,
    songs: !withSongs ? undefined : entries === null ? NO_SONGS : librarySongsOf(entries),
  };
};
