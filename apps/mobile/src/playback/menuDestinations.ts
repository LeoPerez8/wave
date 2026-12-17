import {
  goToDestination,
  ytSongArtist,
  type GoToDestination,
  type GoToEntry,
  type GoToLookups,
  type GoToSong,
  type YtSong,
} from "@wave/core";

import { albumRowInMemory, artistRowInMemory } from "@/library/libraryMemory";
import type { ArtistImageSource } from "@/catalog/ArtistImage";

import { isLibraryTrack, isUnsearchedTrack, type TrackItem } from "./actionTargets";

/** A Go to entry's thumbnail: an album's cover file, or the artist `ArtistImage` draws. */
export type MenuThumbImage = string | ArtistImageSource;

/** Where a song menu's Go to entry leads: its second line and thumbnail (Core's `goToDestination`). */
export type MenuDestination = GoToDestination<MenuThumbImage>;

/**
 * The Library rows a Go to entry opens, from memory only (#2377): the menu reads nothing to
 * open. An album's cover is its thumbnail file; an artist's portrait is their row, which
 * `ArtistImage` draws, offered only when it has an image (never the initial).
 */
const IN_MEMORY: GoToLookups<MenuThumbImage> = {
  album: (id) => {
    const row = albumRowInMemory(id);
    return row === undefined ? undefined : { title: row.title, cover: row.thumbPath };
  },
  artist: (id) => {
    const row = artistRowInMemory(id);
    return row === undefined
      ? undefined
      : { name: row.name, portrait: row.thumbPath === null ? null : row };
  },
};

/** A YT Music (or unsearched) song as its Go to entries name their destinations. */
const ytSongOf = (song: Pick<YtSong, "artists" | "album">): GoToSong<MenuThumbImage> => ({
  album: song.album,
  credit: ytSongArtist(song),
});

/**
 * What [item] says of its album and artists. A streamed or unsearched song's cover is online,
 * not in memory (its menu's heading shows none either): its Go to Album keeps the icon.
 */
const trackSongOf = (item: TrackItem): GoToSong<MenuThumbImage> => {
  if (isLibraryTrack(item)) {
    const { song } = item;
    return {
      album: song.album,
      credit: song.artist,
      artistIds: song.artistIds,
      cover: song.thumbPath,
    };
  }
  return ytSongOf(isUnsearchedTrack(item) ? item.unsearched : item.ytSong);
};

const isGoTo = (entry: GoToEntry): boolean =>
  entry.action === "goToAlbum" || entry.action === "goToArtist";

/**
 * Where [entry] of [item]'s menu leads (Core's `goToDestination`); undefined for any other
 * entry, or with no item.
 */
export const trackDestination = (
  entry: GoToEntry,
  item: TrackItem | undefined,
): MenuDestination | undefined =>
  item === undefined || !isGoTo(entry)
    ? undefined
    : goToDestination(entry, trackSongOf(item), IN_MEMORY);

/** Where [entry] of a YT Music song's menu leads (Core's `goToDestination`); undefined for any other entry. */
export const ytSongDestination = (
  entry: GoToEntry,
  song: Pick<YtSong, "artists" | "album">,
): MenuDestination | undefined =>
  isGoTo(entry) ? goToDestination(entry, ytSongOf(song), IN_MEMORY) : undefined;
