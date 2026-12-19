/**
 * Starred songs without a file (docs/spec.md, Favorites): a favorite stars a song
 * (`songStars.ts`), and a starred song that has no Library file is listed, played and
 * synced as the song it streams, kept as a playlist entry keeps a song without a file
 * (`writePlaylistEntrySong`). A YT Music song starred is one under `yt:<videoId>`
 * (`ytFavoriteWithoutFile`); a song whose file left the Library is listed under the id the
 * Wave account holds its star under. Deleting or downloading a file again never changes the
 * star: it belongs to the song.
 */

import type { StoredPlaylistSong, UnsearchedEntry } from "./playlistEntries.ts";
import { parseTrackId, ytTrackId, type YtSong } from "./ytMusic.ts";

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
