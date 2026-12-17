import {
  goToDestination,
  ytSongArtist,
  type GoToEntry,
  type GoToLookups,
  type GoToSong,
  type YtSong,
} from "@wave/core";

import { albumRowInMemory, artistRowInMemory } from "@/library/libraryMemory";
import type { MenuDestination, MenuThumbImage } from "@/overlay/MenuRow";

import { isLibraryTrack, isUnsearchedTrack, type TrackItem } from "./actionTargets";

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

/**
 * What [item] says of its album and artists. A streamed or unsearched song's cover is online,
 * not in memory (its menu's heading shows none either): its Go to Album keeps the icon.
 */
const songOf = (item: TrackItem): GoToSong<MenuThumbImage> => {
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

/** A YT Music (or unsearched) song as its Go to entries name their destinations. */
export const ytSongOf = (song: Pick<YtSong, "artists" | "album">): GoToSong<MenuThumbImage> => ({
  album: song.album,
  credit: ytSongArtist(song),
});

/** Where [entry] of [item]'s menu leads (Core's `goToDestination`); undefined for any other entry. */
export const menuDestination = (
  entry: GoToEntry,
  item: TrackItem | GoToSong<MenuThumbImage> | undefined,
): MenuDestination | undefined => {
  if (item === undefined || (entry.action !== "goToAlbum" && entry.action !== "goToArtist"))
    return undefined;
  const song = "song" in item || "ytSong" in item || "unsearched" in item ? songOf(item) : item;
  return goToDestination(entry, song, IN_MEMORY);
};
