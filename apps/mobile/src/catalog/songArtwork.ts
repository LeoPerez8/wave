import {
  snapshotSongFind,
  snapshotSongSearch,
  streamedSongCover,
  streamedCoverShown,
} from "@wave/core";
import { artworkUri } from "@wave/client/artworkUri";
import { Image } from "expo-image";
import { Storage } from "expo-sqlite/kv-store";
import { useEffect, useState } from "react";
import { settledTurnEffect } from "@/lib/backgroundWork";
import { namedWork } from "@/lib/stepped";
import { visibleArtwork } from "./visibleArtwork";
import { onLibraryChange } from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { online, subscribeConnectivity } from "@/native/waveNative";
import { WaveYtMusic } from "@/native/waveYtMusic";
import { useYtMusicEnabled, ytMusicEnabled } from "@/settings/ytMusic";
import { searchRecordingInTurn } from "@/ytmusic/askYtMusic";

import { brokenCovers, coverRecovery, type CoverIdentity, type StoredCover } from "./coverRecovery";
import { useVideoAlbumCover } from "./videoAlbumCovers";

export type { CoverIdentity } from "./coverRecovery";

const allowed = () => ytMusicEnabled() && online();
const broken = brokenCovers();
const resolve = coverRecovery({
  allowed,
  read: async (key) => {
    const value = await Storage.getItem("covers.saved." + key);
    return broken.usable(value ? (JSON.parse(value) as StoredCover) : undefined);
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
  cache: async (url) =>
    broken.downloaded(artworkUri((await WaveYtMusic.cacheArtwork(url)).path, "original")!),
});

const pending = new Map<string, Promise<string | undefined>>();

const REMOTE = /^https?:/i;

/**
 * Whether the kept file [uri] can't be drawn, asked once a view says so: the error a view tells may
 * be of the online address it showed just before.
 */
const unreadable = (uri: string): Promise<boolean> =>
  Image.loadAsync({ uri }, { maxWidth: 1, maxHeight: 1 }).then(
    (image) => {
      image.release();
      return false;
    },
    () => true,
  );

/** The address a view shows, `uri`, and the `stored` online cover a file kept on the device replaces. */
interface ShownCover {
  readonly uri: string | undefined;
  readonly stored: string | undefined;
  /** Where the cover is known from before any lookup: its online address or its file. */
  readonly address: string | undefined;
  /** For `uri`'s error, when it is a kept file: goes back to `address` if the file can't be drawn. */
  readonly failed: (() => void) | undefined;
}

/** The address to show for a cover, for a view that draws only that one. */
export const useSongArtwork = (
  input: string | undefined,
  identity: CoverIdentity | undefined,
  pixels: number,
  retry = 0,
): string | undefined => useShownCover(input, identity, pixels, retry).uri;

/** Start after the opening frame. A recycled row discards its answer and cancels queued reads. */
export function useShownCover(
  input: string | undefined,
  identity: CoverIdentity | undefined,
  pixels: number,
  retry = 0,
): ShownCover {
  const enabled = useYtMusicEnabled();
  const albumCover = useVideoAlbumCover(input);
  const url = input ? streamedCoverShown(input, albumCover) : undefined;
  const local = url && !REMOTE.test(url);
  const provider = Boolean(
    identity ||
    (input && /^https?:\/\/[\w.-]+\.(?:ytimg|googleusercontent|ggpht)\.com\//i.test(input)),
  );
  const { title = "", artist = "", videoId, album, isAlbum, isMosaic } = identity ?? {};
  const [answer, setAnswer] = useState<{ key: string; uri: string }>();
  const key =
    local || !provider || (!url && !title)
      ? ""
      : JSON.stringify([title, artist, videoId, album, isAlbum, isMosaic, url, pixels]);
  useEffect(() => {
    if (!key) return;
    let kept = false;
    const watcher = visibleArtwork(
      settledTurnEffect.pipe(namedWork("Visible artwork")),
      () => {
        let work = pending.get(key);
        if (!work) {
          work = resolve(url, { title, artist, videoId, album, isAlbum, isMosaic }, pixels).finally(
            () => pending.delete(key),
          );
          pending.set(key, work);
        }
        return work;
      },
      (uri) => {
        if (broken.has(uri)) return;
        kept = !REMOTE.test(uri);
        setAnswer((previous) =>
          previous?.key === key && previous.uri === uri ? previous : { key, uri },
        );
      },
    );
    const { refresh } = watcher;
    const stopNetwork = subscribeConnectivity(refresh);
    const stop = onLibraryChange(({ kind }) => {
      if (kept) return;
      if (kind === "plays" || kind === "favorites" || kind === "playlists") refresh();
    });
    return () => {
      watcher.stop();
      stop();
      stopNetwork();
    };
    // A retry or provider change starts a fresh resolution even for the same image.
  }, [key, enabled, retry, url, title, artist, videoId, album, isAlbum, isMosaic, pixels]);
  const shown = key && answer?.key === key ? answer.uri : url;
  const uri = provider && !enabled && shown && REMOTE.test(shown) ? undefined : shown;
  // With YT Music off its stored address isn't asked for, not even under a kept file.
  const replaced = uri !== url && url && REMOTE.test(url) && uri && !REMOTE.test(uri);
  const failed =
    uri === undefined || uri === url || REMOTE.test(uri)
      ? undefined
      : () =>
          void unreadable(uri).then((gone) => {
            if (!gone) return;
            broken.add(uri);
            setAnswer((current) => (current?.uri === uri ? undefined : current));
          });
  return { uri, stored: replaced && enabled ? url : uri, address: url, failed };
}
