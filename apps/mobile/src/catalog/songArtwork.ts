import {
  snapshotSongFind,
  snapshotSongSearch,
  streamedSongCover,
  streamedCoverShown,
} from "@wave/core";
import { artworkUri } from "@wave/client/artworkUri";
import { Storage } from "expo-sqlite/kv-store";
import { useEffect, useState } from "react";
import { freeTurn } from "@/lib/backgroundWork";
import { onLibraryChange } from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { online, subscribeConnectivity } from "@/native/waveNative";
import { WaveYtMusic } from "@/native/waveYtMusic";
import { useYtMusicEnabled, ytMusicEnabled } from "@/settings/ytMusic";
import { searchRecordingInTurn } from "@/ytmusic/askYtMusic";

import { coverRecovery, type CoverIdentity, type StoredCover } from "./coverRecovery";
import { useVideoAlbumCover } from "./videoAlbumCovers";

export type { CoverIdentity } from "./coverRecovery";

const allowed = () => ytMusicEnabled() && online();
const resolve = coverRecovery({
  allowed,
  read: async (key) => {
    const value = await Storage.getItem("covers.saved." + key);
    return value ? (JSON.parse(value) as StoredCover) : undefined;
  },
  save: (key, value) => Storage.setItem("covers.saved." + key, JSON.stringify(value)),
  find: (identity, artworkUrl) =>
    appRuntime.runPromise(
      // oxlint-disable-next-line react/rules-of-hooks -- Effect resolves the service.
      LibraryStore.use((store) => store.visibleArtwork({ ...identity, artworkUrl })),
    ),
  search: async ({ title, artist, album }) => {
    const credit = { title, artist, album: album ?? null, durationMs: null };
    const result = await searchRecordingInTurn("fill", snapshotSongSearch(credit), undefined, true);
    if (!result) return undefined;
    const match = snapshotSongFind(credit, result);
    return match.kind === "found" ? streamedSongCover(match.song) : undefined;
  },
  // The same filesDir/artwork originals as playback, independent of the audio cache.
  cache: async (url) => artworkUri((await WaveYtMusic.cacheArtwork(url)).path, "original")!,
});

const pending = new Map<string, Promise<string | undefined>>();

/** Start after the opening frame. A recycled row discards its answer and cancels queued reads. */
export function useSongArtwork(
  input: string | undefined,
  identity: CoverIdentity | undefined,
  pixels: number,
  retry = 0,
) {
  const enabled = useYtMusicEnabled();
  const albumCover = useVideoAlbumCover(input);
  const url = input ? streamedCoverShown(input, albumCover) : undefined;
  const local = url && !/^https?:/i.test(url);
  const provider = Boolean(
    identity ||
    (input && /^https?:\/\/[\w.-]+\.(?:ytimg|googleusercontent|ggpht)\.com\//i.test(input)),
  );
  const { title = "", artist = "", videoId, album, isAlbum } = identity ?? {};
  const [answer, setAnswer] = useState<{ key: string; uri: string }>();
  const key =
    local || !provider || (!url && !title)
      ? ""
      : JSON.stringify([title, artist, videoId, album, isAlbum, url, pixels]);
  useEffect(() => {
    if (!key) return;
    let live = true;
    let waiting = false;
    let kept = false;
    const refresh = () => {
      if (waiting) return;
      waiting = true;
      void freeTurn("Visible artwork")
        .then(async () => {
          waiting = false;
          if (!live) return;
          let work = pending.get(key);
          if (!work) {
            work = resolve(url, { title, artist, videoId, album, isAlbum }, pixels).finally(() =>
              pending.delete(key),
            );
            pending.set(key, work);
          }
          const uri = await work;
          if (live && uri) {
            kept = !/^https?:/i.test(uri);
            setAnswer((previous) =>
              previous?.key === key && previous.uri === uri ? previous : { key, uri },
            );
          }
        })
        .catch(() => {
          /* Keep the displayed cover and retry on the next sighting. */
        });
    };
    refresh();
    const stopNetwork = subscribeConnectivity(refresh);
    const stop = onLibraryChange(({ kind }) => {
      if (kept) return;
      if (kind === "plays" || kind === "favorites" || kind === "playlists") refresh();
    });
    return () => {
      live = false;
      stop();
      stopNetwork();
    };
    // A retry or provider change starts a fresh resolution even for the same image.
    // oxlint-disable-next-line react/exhaustive-effect-dependencies
  }, [key, enabled, retry, url, title, artist, videoId, album, isAlbum, pixels]);
  const shown = key && answer?.key === key ? answer.uri : url;
  return provider && !enabled && shown && /^https?:/i.test(shown) ? undefined : shown;
}
