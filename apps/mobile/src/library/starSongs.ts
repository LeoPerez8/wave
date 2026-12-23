import {
  dislikeKeys,
  favoriteSongs,
  isDisliked,
  ytFavoriteWithoutFile,
  ytTrackId,
  type FavoriteSource,
} from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { showError } from "@/overlay/alert";
import { showFavoriteToast } from "@/overlay/favoriteToast";
import type { FindInLibrary } from "@/ytmusic/libraryFinder";

import { dislikedSongsNow, forgetDislikes, loadDislikes } from "./dislikes";
import {
  restoreStars,
  setFavorites,
  setFavoritesWithoutFile,
  unstarFavoritesWithoutFile,
} from "./favorites";
import { publishUnstarred, publishYtSongSignal } from "./libraryChanges";
import type { SongRow } from "@wave/client";

/**
 * Favoriting never downloads (docs/spec.md, "Favorites without a file"):
 * starring any song, the Library's or a YT Music song, flips its star at once
 * everywhere and queues nothing.
 *
 * - A Library song, with a file or missing, is starred as the Library's song.
 * - A YT Music song the Library doesn't have is starred as its song, with no
 *   file (synced); a save that later brings its file in finds the same song,
 *   so the star stays where it is.
 *
 * A favorite isn't disliked: starring a disliked song removes its dislike
 * (Core's `favoriteSongs`).
 */
export interface SongsToStar {
  /** Library songs, with a file or missing. */
  readonly tracks: readonly SongRow[];
  /** YT Music songs, streamed: each the Library's song when [find] says the Library has it. */
  readonly ytSongs: readonly NativeYtSong[];
  /**
   * Favorites without a file by id, for those with no video to unstar by (Favorites'
   * unsearched rows): unstarring only.
   */
  readonly withoutFile?: readonly string[];
}

/**
 * Stars ([on]) or unstars [songs], the Library's and YT Music's.
 * [source] says whether a toast confirms it (Core's `favoriteToast`). An unstar's has Undo, which
 * stars the songs it unstarred again since when they were; nothing learns of it as a new star.
 */
export const starSongs = (
  { tracks, ytSongs, withoutFile: ids = [] }: SongsToStar,
  on: boolean,
  find: FindInLibrary,
  source: FavoriteSource,
): Promise<void> => {
  const library = new Map(tracks.map((song) => [song.id, song]));
  const streamed: NativeYtSong[] = [];
  for (const song of ytSongs) {
    const track = find(song);
    if (track === null) streamed.push(song);
    else library.set(track.id, track);
  }
  if (on)
    publishYtSongSignal(
      "favorite",
      ytSongs.map((song) => song.videoId),
    );
  // The Library's unstars say it themselves (`setFavorites`).
  else publishUnstarred(streamed.map((song) => ytTrackId(song.videoId)));
  // A favorite isn't disliked (Core's `favoriteSongs`): starring a disliked song removes its dislike.
  // A YT Music song the Library has may have been disliked by its video, before its file came.
  const identities = [
    ...tracks.map(({ id }) => ({ id })),
    ...ytSongs.map((song) => ({ id: find(song)?.id, videoId: song.videoId })),
  ];
  const undisliked = loadDislikes().then(() => {
    const disliked = dislikedSongsNow();
    const { changes } = favoriteSongs(
      identities.map((song) => ({
        song,
        favorite: false,
        disliked: isDisliked(disliked, song),
      })),
      on,
    );
    return forgetDislikes(changes.removeDislike.flatMap(dislikeKeys));
  });
  const stars = setFavorites([...library.keys()], on);
  // Unstarring takes back the songs' favorites without a file too, the ones the Library has by now
  // included, so none stars them later; one by video takes any kept under a recording key that
  // streams it (a song that left the Library).
  const withoutFile = setFavoritesWithoutFile(
    (on ? streamed : ytSongs).map((song) => ytFavoriteWithoutFile(song)),
    on,
  );
  const byId = on ? [] : unstarFavoritesWithoutFile(ids);
  const undo = (): void => {
    void Promise.all([stars, withoutFile, byId])
      .then((unstarred) => restoreStars(unstarred.flat()))
      .catch((error: unknown) =>
        showError(currentLocalisation().strings.playbackText.couldntUpdateTheSong, error),
      );
  };
  showFavoriteToast(
    source,
    on,
    library.size + new Set(streamed.map((song) => song.videoId)).size + (on ? 0 : ids.length),
    undo,
  );
  return Promise.all([stars, withoutFile, byId, undisliked]).then(() => undefined);
};
