import {
  currentEntry,
  keepStreamedAlbum,
  originalAmong,
  originalSearchQuery,
  readStreamedAlbums,
  storedStreamedAlbums,
  streamedAlbumKnown,
  type StreamedAlbums,
} from "@wave/core";
import * as Result from "effect/Result";

import { freeTurn } from "@/lib/backgroundWork";
import { persistedSetting } from "@/lib/persistedSetting";
import { online, subscribeConnectivity } from "@/native/waveNative";
import { WaveYtDownloads } from "@/native/waveYtDownloads";
import { subscribeYtMusicEnabled, ytMusicEnabled } from "@/settings/ytMusic";
import { readYtAlbum } from "@/ytmusic/albumPages";
import { askYtMusic } from "@/ytmusic/askYtMusic";
import { withSearchTurn } from "@/ytmusic/searchAllowance";

import { playingAlbum } from "./playingAlbum";
import { queueState } from "./Queue";
import { learnQueueTracks, queueTracks } from "./queueTracks";

/** The albums found, kept on this phone (never synced). */
const albums = persistedSetting<StreamedAlbums>({
  key: "playback.streamedAlbums",
  read: readStreamedAlbums,
  write: storedStreamedAlbums,
  // Up to 2,000 answers: written off the turn that found one.
  asyncWrite: true,
});

/**
 * Finds the playing streamed song's album when it was queued without one (`playingAlbum`).
 * Call it once per JS runtime (`startServices` does).
 */
export const startPlayingAlbum = (): void => {
  const queued = (trackId: string) => queueTracks.get().get(trackId);
  const { follow } = playingAlbum({
    playing: () => {
      const entry = currentEntry(queueState.get());
      return (entry && queued(entry.trackId)) ?? null;
    },
    queued,
    known: (videoId) => streamedAlbumKnown(albums.get(), videoId, Date.now()),
    keep: (videoId, album) => albums.set(keepStreamedAlbum(albums.get(), videoId, album)),
    now: Date.now,
    allowed: () => ytMusicEnabled() && online(),
    turn: () => freeTurn("Playing song's album"),
    albumOf: async (videoId) => (await WaveYtDownloads.watchSong(videoId)).albumId,
    titleOf: async (albumId) => (await readYtAlbum(albumId)).title,
    originalAlbum: async (song) => {
      const query = originalSearchQuery(song);
      const answer = await askYtMusic((yt) =>
        withSearchTurn("originals", query, yt.searchSongs(query)),
      );
      if (Result.isFailure(answer)) throw new Error("The search for the original failed");
      return originalAmong(song, answer.success.songs)?.album ?? null;
    },
    learn: (track) => learnQueueTracks([track]),
  });
  queueState.subscribe(follow);
  queueTracks.subscribe(follow);
  subscribeConnectivity(follow);
  subscribeYtMusicEnabled(follow);
  follow();
};
