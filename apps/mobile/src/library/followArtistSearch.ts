import {
  artistFindText,
  artistPhotoQuery,
  createFindableList,
  followArtistKey,
  knownPages,
  mergeFollowArtistSearch,
  type DeezerFollowArtist,
  type FollowedArtist,
} from "@wave/core";
import type { ArtistRow } from "@wave/client";
import { askFollowArtists } from "@wave/client/follows/followArtistSearch";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { useScreenSight } from "@/lib/screenSight";
import { useScreenSettled } from "@/lib/screenTiming";
import { online } from "@/native/waveNative";
import { artistPhotosEnabled, useArtistPhotosEnabled } from "@/settings/artistPhotos";
import { followedArtistsEnabled, useFollowedArtistsEnabled } from "@/settings/followedArtists";
import { useArtistPhoto } from "./artistPhotos";
import { useArtists } from "./hooks";

const portraits = knownPages<string | null>(64);
const slots = Semaphore.makeUnsafe(2);

/** Following keeps the Deezer identity across visits, but not its portrait URL. */
export function useFollowPortrait(follow: FollowedArtist, local: ArtistRow | undefined) {
  const { name, key, deezerId } = follow;
  const saved = useArtistPhoto(local?.name ?? name);
  const enabled = useFollowedArtistsEnabled();
  const photos = useArtistPhotosEnabled();
  const settled = useScreenSettled();
  const remote = !local?.thumbPath && !local?.artworkPath && !saved && enabled && photos;
  const id = deezerId === null ? `name:${key}` : String(deezerId);
  const [answer, setAnswer] = useState<{ id: string; url: string | null }>();
  const url = answer?.id === id ? answer.url : portraits.get(id);
  useEffect(() => {
    if (!remote || !settled || url !== undefined || !online()) return;
    const query = artistPhotoQuery(name);
    if (query === null) return;
    const controller = new AbortController();
    const { signal } = controller;
    const load = Effect.promise(async () => {
      if (signal.aborted || !online() || !artistPhotosEnabled() || !followedArtistsEnabled())
        return;
      const timeout = setTimeout(() => controller.abort(), 10000);
      const found = await askFollowArtists(fetch, query, signal);
      clearTimeout(timeout);
      if (signal.aborted || !found) return;
      const match =
        deezerId === null
          ? mergeFollowArtistSearch([], [], found).find((artist) => artist.key === key)
          : found.find((artist) => artist.deezerId === deezerId);
      const result = match?.imageUrl ?? null;
      portraits.set(id, result);
      setAnswer({ id, url: result });
    });
    void Effect.runPromiseExit(Semaphore.withPermit(slots, load), { signal });
    return () => controller.abort();
  }, [remote, settled, url, name, key, id, deezerId]);
  if (local && !remote) return local;
  return {
    name: local?.name ?? name,
    thumbPath: null,
    artworkPath: null,
    imageUrl: remote ? url : null,
  };
}

/** Local matches show immediately; only the artist query goes to Deezer after a pause. */
export const useFollowArtistSearch = (query: string, enabled: boolean) => {
  const artists = useArtists();
  const libraryByKey = useMemo(
    () => new Map(artists.map((artist) => [followArtistKey(artist.name), artist])),
    [artists],
  );
  const finder = useMemo(
    () => createFindableList(artists, (artist) => artistFindText(artist.name), true),
    [artists],
  );
  const text = query.trim();
  const sight = useScreenSight();
  const visible = useSyncExternalStore(sight.subscribe, sight.visible);
  const [answer, setAnswer] = useState<{
    query: string;
    artists: readonly DeezerFollowArtist[];
    failed: boolean;
  } | null>(null);

  useEffect(() => {
    if (text === "" || !enabled || !visible) return;
    const controller = new AbortController();
    let current = true;
    // The request gets 10 s once the 350 ms debounce has passed.
    const timeout = setTimeout(() => controller.abort(), 10_350);
    const debounce = setTimeout(() => {
      if (!followedArtistsEnabled()) return;
      void (async () => {
        const found = await askFollowArtists(fetch, text, controller.signal);
        clearTimeout(timeout);
        if (current && artistPhotosEnabled()) {
          for (const artist of found ?? []) portraits.set(String(artist.deezerId), artist.imageUrl);
        }
        if (current) setAnswer({ query: text, artists: found ?? [], failed: found === null });
      })();
    }, 350);
    return () => {
      current = false;
      clearTimeout(debounce);
      clearTimeout(timeout);
      controller.abort();
    };
  }, [text, enabled, visible]);

  const online = enabled && answer?.query === text ? answer : null;
  return {
    libraryByKey,
    results:
      text === ""
        ? []
        : mergeFollowArtistSearch(artists, finder.show(text).songs, online?.artists ?? []),
    failed: online?.failed ?? false,
    pending: enabled && online === null,
  };
};
