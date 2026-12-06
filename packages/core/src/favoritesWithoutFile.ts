/**
 * Favorites without a file (docs/spec.md, Language): favorites of songs this
 * phone's Library doesn't have, each kept with the song as a playlist entry
 * keeps a song without a file (`writePlaylistEntrySong`). A YT Music song
 * starred is one under `yt:<videoId>` (`ytFavoriteWithoutFile`); a song that
 * left the Library keeps its recording key, so a file with that key brought
 * back meets its star again. They sync with the Wave account as favorites
 * carrying their song (`SyncFavorite.ytSong`). When a song matching one
 * enters the Library (a download, any download, or a scan finding its file),
 * the star moves to the Library song with the same star date
 * (`settleFavoritesWithoutFile`).
 */

import type { StoredPlaylistSong, UnsearchedEntry } from "./playlistEntries.ts";
import {
  libraryFinder,
  parseTrackId,
  ytTrackId,
  type LibrarySongKey,
  type YtSong,
} from "./ytMusic.ts";

/** The song a favorite without a file is kept with, as written: a YT Music song, or an unsearched one. */
export type FavoriteWithoutFileSong =
  | { readonly source: "stream"; readonly song: YtSong & { readonly albumId?: string | null } }
  | UnsearchedEntry;

/** A favorite without a file to keep: its id and its song. */
export interface NewFavoriteWithoutFile {
  /** `yt:<videoId>` for a YT Music song starred; the recording key of a song that left the Library. */
  readonly id: string;
  readonly song: FavoriteWithoutFileSong;
}

/** A favorite without a file as kept: its id, its song as read back, and when it was starred. */
export interface FavoriteWithoutFile {
  readonly id: string;
  readonly song: StoredPlaylistSong;
  readonly addedAt: number;
}

/** [song], a YT Music song starred, as a favorite without a file: kept under its video. */
export const ytFavoriteWithoutFile = (
  song: YtSong & { readonly albumId?: string | null },
): NewFavoriteWithoutFile => ({ id: ytTrackId(song.videoId), song: { source: "stream", song } });

/** The YouTube Music video [favorite] streams, or null when it has none (an unsearched song). */
export const favoriteWithoutFileVideo = (
  favorite: Pick<FavoriteWithoutFile | NewFavoriteWithoutFile, "id" | "song">,
): string | null => {
  if (favorite.song.source === "stream") return favorite.song.song.videoId;
  const ref = parseTrackId(favorite.id);
  return ref?.kind === "yt" ? ref.videoId : null;
};

/** A song just written to the Library, as settling sees it. */
export interface EnteringSong extends LibrarySongKey {
  readonly id: number;
  /** The YouTube Music video it was downloaded from; null for a scanned file or a Soulseek download. */
  readonly videoId: string | null;
  /** Its recording key, when known. */
  readonly recordingKey?: string | null;
}

/** A Library song that takes a star from favorites without a file, and the date it was starred. */
export interface SettledStar {
  readonly trackId: number;
  readonly addedAt: number;
}

/** What songs entering the Library settle (`settleFavoritesWithoutFile`). */
export interface SettledFavorites {
  /** The tracks that get their star, each once, at the earliest star date of the favorites it settles. */
  readonly star: readonly SettledStar[];
  /** The ids of the favorites without a file settled, which are removed. */
  readonly settled: readonly string[];
}

/**
 * Which of [favorites] the [songs] just written to the Library (downloaded
 * or scanned) settle: one downloaded from a favorite's video is it, whatever
 * its tags say; then one with the recording key a favorite is kept under;
 * then any other that is the recording, as `libraryFinder` matches a YT
 * Music song (title, a shared artist, length within a few seconds), so
 * another take settles nothing. A song starred under two videos settles
 * both and is starred once, at the earlier date.
 */
export const settleFavoritesWithoutFile = (
  favorites: readonly FavoriteWithoutFile[],
  songs: readonly EnteringSong[],
): SettledFavorites => {
  if (favorites.length === 0 || songs.length === 0) return { star: [], settled: [] };
  const byVideo = new Map<string, EnteringSong>();
  const byKey = new Map<string, EnteringSong>();
  for (const song of songs) {
    if (song.videoId !== null) byVideo.set(song.videoId, song);
    if (song.recordingKey != null) byKey.set(song.recordingKey, song);
  }
  const find = libraryFinder(songs);
  const star = new Map<number, number>();
  const settled: string[] = [];
  for (const favorite of favorites) {
    const video = favoriteWithoutFileVideo(favorite);
    const song =
      (video === null ? undefined : byVideo.get(video)) ??
      byKey.get(favorite.id) ??
      find(favorite.song.song);
    if (song === null) continue;
    const held = star.get(song.id);
    star.set(song.id, held === undefined ? favorite.addedAt : Math.min(held, favorite.addedAt));
    settled.push(favorite.id);
  }
  return { star: [...star].map(([trackId, addedAt]) => ({ trackId, addedAt })), settled };
};
