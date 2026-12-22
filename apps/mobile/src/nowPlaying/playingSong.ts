import { currentLocalisation } from "@/localisation/localisation";
import { useEffect, useMemo } from "react";
import { scopedSongStarredNow, rememberSongFavorite } from "@/library/favorites";
import { onDownloadedRecording, onLibraryChange } from "@/library/libraryChanges";
import { confirmDeleteSongs } from "@/library/deleteSongs";
import { dislikeSongs } from "@/library/dislikeSongs";
import { LibraryStore } from "@/library/LibraryStore";
import { type SongRow } from "@wave/client";
import { subscribeAll } from "@wave/client/externalStore";
import { appRuntime } from "@/library/runtime";
import { starSongs } from "@/library/starSongs";
import { showError } from "@/overlay/alert";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { streamPlayingInstead } from "@/playback/actions";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { downloadMissingSongs, downloadYtSong } from "@/ytmusic/YtDownloads";
import { createDeletePlayingSong } from "./deletePlayingSong";
import { createNowPlayingSongLookup, playingSongTarget } from "./songLookup";
import { type PlayingSongTarget } from "@wave/client";
import { createNowPlayingSongActions } from "./songActions";
import { useFollowWhileShown } from "./closedFollow";

/** A playing-song lookup reading the Library store, following its changes and downloads. */
export const createPlayingSongLookup = (): ReturnType<typeof createNowPlayingSongLookup> => {
  const lookup = createNowPlayingSongLookup({
    read: (target, signal) => {
      signal.throwIfAborted();
      return appRuntime.runPromise(
        // oxlint-disable-next-line react/rules-of-hooks -- Effect service access.
        LibraryStore.use((store) => store.nowPlayingSong(target)),
        { signal },
      );
    },
  });
  onLibraryChange(lookup.change);
  onDownloadedRecording(lookup.downloaded);
  return lookup;
};

export const nowPlayingSongLookup = createPlayingSongLookup();

/**
 * The playing song as the media notification's star follows it (`startNotificationStar`): a
 * YT Music song is read as it starts playing, with Now Playing closed too. Now Playing's star
 * takes its answer until its own is read (`usePlayingStarAnswer`).
 */
export const followedSongLookup = createPlayingSongLookup();

/** Now Playing's Download on a song with a file (`createDeletePlayingSong`). */
const deletePlayingSong = createDeletePlayingSong<SongRow & { readonly path: string }>({
  leaving: (track) =>
    appRuntime
      // oxlint-disable-next-line react/rules-of-hooks -- Effect service access.
      .runPromise(LibraryStore.use((store) => store.leavingSong(track.id)))
      .catch(() => null),
  ytMusicOn: ytMusicEnabled,
  confirmDelete: confirmDeleteSongs,
  streamInstead: streamPlayingInstead,
});

export const nowPlayingSongActions = createNowPlayingSongActions(nowPlayingSongLookup, {
  download: (command, target) => {
    switch (command.kind) {
      case "delete":
        void deletePlayingSong(target, command.track).catch(songActionFailed);
        break;
      case "missing":
        downloadMissingSongs([command.id]);
        break;
      case "stream":
        downloadYtSong(command.song as NativeYtSong);
        break;
      case "gone":
        void showError(
          currentLocalisation().strings.playbackText.couldntDownloadTheSong,
          currentLocalisation().strings.playbackText.theSongIsNoLongerInTheLibrary,
        );
        break;
    }
  },
  delete: (target, track) => {
    void deletePlayingSong(target, track as SongRow & { readonly path: string }).catch(
      songActionFailed,
    );
  },
  starred: (target, answer) =>
    scopedSongStarredNow(answer.track?.id ?? null, target.song?.videoId ?? null, answer),
  star: (target, answer, on) => {
    const track = answer.track;
    if (track !== null) rememberSongFavorite(track.id, answer.favorite);
    // The one-song answer is sufficient for starSongs; it never acquires a global finder.
    void starSongs(
      {
        tracks: track === null ? [] : [track],
        ytSongs: target.song === null ? [] : [target.song as NativeYtSong],
      },
      on,
      () => track,
      "nowPlaying",
    ).catch(songActionFailed);
  },
  // As the song's menu dislikes it; disliking the song that plays skips it (`dislikeSongs`).
  dislike: (target, answer, on) =>
    dislikeSongs(
      {
        tracks: answer.track === null ? [] : [answer.track],
        ytSongs: target.song === null ? [] : [target.song as NativeYtSong],
      },
      on,
      () => answer.track,
    ),
});
export const songActionFailed = (error: unknown): void => {
  void showError(currentLocalisation().strings.playbackText.couldntUpdateTheSong, error);
};

export const usePlayingSongTarget = (
  trackId: string | null,
  song: NativeYtSong | null,
): PlayingSongTarget | null => useMemo(() => playingSongTarget(trackId, song), [trackId, song]);

/** One owner drives settlement; the controls only observe its shared answer. */
export const usePreparePlayingSong = (
  target: PlayingSongTarget | null,
  shown: boolean,
  settled: boolean,
): void => {
  useEffect(() => {
    nowPlayingSongLookup.update(target, shown, settled);
    return () => nowPlayingSongLookup.update(target, false, false);
  }, [target, shown, settled]);
};
export const usePlayingSongAnswer = (target: PlayingSongTarget | null, shown = true) =>
  useFollowWhileShown(
    nowPlayingSongLookup.subscribe,
    () => nowPlayingSongLookup.get(target),
    shown,
    target,
  );

const subscribeStarAnswer = subscribeAll(nowPlayingSongLookup, followedSongLookup);

/**
 * The answer Now Playing's star draws from. Closed, the sheet reads the song only once playback
 * is quiet or it opens (`closedFollow.ts`), so until then the star takes the answer the
 * notification's star already holds, and shows the song's real star on its first frame.
 */
export const usePlayingStarAnswer = (target: PlayingSongTarget | null, shown = true) =>
  useFollowWhileShown(
    subscribeStarAnswer,
    () => nowPlayingSongLookup.get(target) ?? followedSongLookup.get(target),
    shown,
    target,
  );
