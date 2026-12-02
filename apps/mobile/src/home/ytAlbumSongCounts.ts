import {
  keepYtAlbumSongCount,
  readKeptYtAlbumSongCounts,
  ytAlbumPageSongCount,
  ytAlbumSongCountsToRead,
  type KeptYtAlbumSongCounts,
} from "@wave/core";
import { Effect } from "effect";
import { Storage } from "expo-sqlite/kv-store";
import { useEffect, useSyncExternalStore } from "react";

import { makeExternalStore, type ExternalStore } from "@wave/client/externalStore";
import { appRuntime } from "@/library/runtime";
import { online, subscribeConnectivity } from "@/native/waveNative";
import { useYtMusicEnabled, ytMusicEnabled } from "@/settings/ytMusic";
import { YtMusic } from "@/ytmusic/YtMusic";

/**
 * One-song YT Music albums on Home (#1638): the song count of each YT Music
 * album Home shows, read from its page once (the same read its album screen
 * makes) and kept across restarts, so a one-song album shows as its song at
 * once next time (Core's `ytAlbumPageSongCount`, `homeCardsShown`).
 */

const KEY = "ytmusic.albumSongCounts";
/** How many albums' counts are kept, the latest read first: a few Homes' worth. */
const KEPT = 200;

const read = (): KeptYtAlbumSongCounts => {
  try {
    const stored = Storage.getItemSync(KEY);
    return stored === null ? {} : readKeptYtAlbumSongCounts(JSON.parse(stored));
  } catch {
    return {};
  }
};

let counts: ExternalStore<KeptYtAlbumSongCounts> | undefined;
const store = () => (counts ??= makeExternalStore(read()));

/** Albums whose page is being read now, so each is asked once at a time. */
const asked = new Set<string>();
let reading = Promise.resolve();

/** Reads [browseId]'s page after the reads before it, and keeps its count; a failure is asked again later. */
const readCount = (browseId: string): void => {
  asked.add(browseId);
  reading = reading.then(async () => {
    if (!ytMusicEnabled() || !online()) {
      asked.delete(browseId);
      return;
    }
    try {
      const page = await appRuntime.runPromise(Effect.flatMap(YtMusic, (yt) => yt.album(browseId)));
      const next = keepYtAlbumSongCount(
        store().get(),
        browseId,
        ytAlbumPageSongCount(browseId, page),
        KEPT,
      );
      store().set(next);
      try {
        Storage.setItemSync(KEY, JSON.stringify(next));
      } catch {
        // Kept for this run only: the next run reads the page again.
      }
    } catch {
      // Offline or no answer: the card stays an album until the count is read.
    } finally {
      asked.delete(browseId);
    }
  });
};

/**
 * The kept song counts of YT Music albums, reading those of [browseIds] (the
 * albums Home shows) not kept yet, while YT Music is on and the phone online.
 * The cards show as albums until their count arrives.
 */
export const useYtAlbumSongCounts = (browseIds: readonly string[]): KeptYtAlbumSongCounts => {
  const kept = useSyncExternalStore(store().subscribe, store().get);
  const enabled = useYtMusicEnabled();
  const key = browseIds.join(",");
  useEffect(() => {
    if (key === "" || !enabled) return;
    const ask = () => {
      if (!online()) return;
      for (const id of ytAlbumSongCountsToRead(key.split(","), store().get(), asked)) readCount(id);
    };
    ask();
    // Back online, the albums still unknown are read.
    return subscribeConnectivity(ask);
  }, [key, enabled]);
  return kept;
};
