/**
 * Streamed songs' square album covers (#2451): a song known only by its video
 * shows the video's thumbnail, whose centre square still cuts a music video's
 * frame. YT Music files most such songs under an album; its cover is looked up
 * once per video (the watch page, then the album page) and kept on the phone,
 * so every screen that draws the thumbnail shows the album's cover instead
 * (Core's `streamedCoverShown`). A video with no album is kept as having none,
 * so it isn't asked again; a lookup that fails is asked again next launch.
 * Lookups wait for a settled screen and a free turn, one at a time, and run
 * only with YT Music on and Android online (`videoAlbumCoverLookups`).
 */
import {
  coverVideoId,
  keepVideoAlbumCover,
  readVideoAlbumCovers,
  storedVideoAlbumCovers,
  type VideoAlbumCovers,
} from "@wave/core";
import { useCallback, useEffect, useSyncExternalStore } from "react";

import { freeTurn } from "@/lib/backgroundWork";
import { persistedSetting } from "@/lib/persistedSetting";
import { isScreenSettled, onScreenSettled } from "@/lib/timing";
import { online } from "@/native/waveNative";
import { WaveYtDownloads } from "@/native/waveYtDownloads";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { readYtAlbum } from "@/ytmusic/albumPages";

import { videoAlbumCoverLookups } from "./videoAlbumCoverLookups";

const covers = persistedSetting<VideoAlbumCovers>({
  key: "covers.videoAlbums",
  read: readVideoAlbumCovers,
  write: storedVideoAlbumCovers,
  // Up to 2,000 covers: written off the turn that found one, and covers found in a row once.
  asyncWrite: true,
  persistDelayMs: 2000,
  persistMaxDelayMs: 10_000,
});

/** Resolves once the screen on show has settled. */
const settled = (): Promise<void> =>
  new Promise((resolve) => {
    if (isScreenSettled()) {
      resolve();
      return;
    }
    const stop = onScreenSettled(() => {
      stop();
      resolve();
    });
  });

const lookups = videoAlbumCoverLookups({
  kept: covers.get,
  keep: (videoId, cover) => covers.set(keepVideoAlbumCover(covers.get(), videoId, cover)),
  allowed: () => ytMusicEnabled() && isScreenSettled() && online(),
  turn: async () => {
    await settled();
    await freeTurn("Video album covers");
  },
  albumOf: async (videoId) => (await WaveYtDownloads.watchSong(videoId)).albumId,
  albumCover: async (albumId) => (await readYtAlbum(albumId)).artworkUrl,
});

const noSubscription = () => () => {};

/**
 * The square album cover of video [videoId]: the cover, null when the video
 * has none, undefined until found or with no video. Asks for it once when
 * unknown; re-renders only when its own changes.
 */
export const useVideoAlbumCoverOf = (videoId: string | null): string | null | undefined => {
  const subscribe = videoId === null ? noSubscription : covers.subscribe;
  const getSnapshot = useCallback(
    () => (videoId === null ? undefined : covers.get().get(videoId)),
    [videoId],
  );
  const cover = useSyncExternalStore(subscribe, getSnapshot);
  useEffect(() => {
    if (videoId !== null && cover === undefined) lookups.ask(videoId);
  }, [videoId, cover]);
  return cover;
};

/** The square album cover of the video whose thumbnail [uri] is (`useVideoAlbumCoverOf`). */
export const useVideoAlbumCover = (uri: string | undefined): string | null | undefined =>
  useVideoAlbumCoverOf(coverVideoId(uri));
