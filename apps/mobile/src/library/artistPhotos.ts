/**
 * Artist photos (docs/spec.md, "Artist photos"): looked up online by name in
 * the background, a few at a time, and cached as files beside the album
 * artwork. Which artist to look up, which result to take and when to give up
 * is Core's (`artistPhotoLookups`, `pickArtistPhoto`, `artistPhotosUnreachable`);
 * this file fetches and saves.
 */
import {
  artistPhotoRetryAt,
  artistPhotosUnreachable,
  failuresInARow,
  identityKey,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useMemo, useSyncExternalStore } from "react";

import { makeExternalStore } from "@wave/client/externalStore";
import { findArtistPhoto } from "@wave/client/artworkLookup";
import { WaveNative } from "@/native/waveNative";
import { artistPhotosEnabled, useArtistPhotosEnabled } from "@/settings/artistPhotos";

import type { ArtistPhotoLookup, ArtistPhotoRecord } from "@wave/client/db/artistPhotos";
import { keepArtistPhotos, publishArtistPhotoBatch, type ArtistPhoto } from "./artistPhotoBatch";
import { forgetPortraits, portraitCount, restorePortraits } from "./portraitCache";
import { LibraryStore } from "./LibraryStore";

/** Downloaded photos by artist key, loaded from the store when lookups start. */
const photos = makeExternalStore<ReadonlyMap<string, ArtistPhoto>>(new Map());

/**
 * [name]'s downloaded photo, or null (none yet, no match, or downloads turned
 * off): the artist's album-artwork image shows instead.
 */
export const useArtistPhoto = (name: string): ArtistPhoto | null => {
  const enabled = useArtistPhotosEnabled();
  const photo = useSyncExternalStore(photos.subscribe, () => photos.get().get(identityKey(name)));
  return enabled ? (photo ?? null) : null;
};

/** `useArtistPhoto`, read once as a tap happens. */
export const artistPhotoNow = (name: string): ArtistPhoto | null =>
  artistPhotosEnabled() ? (photos.get().get(identityKey(name)) ?? null) : null;

/** Skip a remote lookup if the row already has a downloaded portrait. */
export const hasArtistPhoto = (name: string) => photos.get().has(identityKey(name));

/** One subscription for a visible group of artists (for example a Home shelf). */
export const useArtistPhotos = (names: readonly string[]): ReadonlyMap<string, ArtistPhoto> => {
  const enabled = useArtistPhotosEnabled();
  const all = useSyncExternalStore(photos.subscribe, photos.get);
  return useMemo(() => {
    const result = new Map<string, ArtistPhoto>();
    if (enabled) {
      names.forEach((name) => {
        const photo = all.get(identityKey(name));
        if (photo) result.set(name, photo);
      });
    }
    return result;
  }, [all, enabled, names]);
};

/** Clear is available even on a device with only streamed artists. */
export const useArtistPhotoCount = (): number => {
  useEffect(() => {
    void restorePortraits();
  }, []);
  const local = useSyncExternalStore(photos.subscribe, () => photos.get().size);
  return local + useSyncExternalStore(portraitCount.subscribe, portraitCount.get);
};

/** Lookups running at once: enough to get through a library, gentle on the service. */
const CONCURRENCY = 3;
/** A lookup (search and both downloads) that takes longer than this has failed. */
const LOOKUP_TIMEOUT = "30 seconds";
/** Searches [artist], picks the confident match and saves its photo. */
const lookUp = (artist: ArtistPhotoLookup) =>
  Effect.tryPromise(async (signal): Promise<ArtistPhotoRecord> => {
    const photo = await findArtistPhoto(artist.name, artist.query, signal);
    const checkedAt = Date.now();
    if (photo === null) return { outcome: "unmatched", checkedAt };
    const files = await WaveNative.saveArtistPhoto(artist.key, photo.thumbUrl, photo.largeUrl);
    return { outcome: "found", checkedAt, ...files };
  }).pipe(
    Effect.timeout(LOOKUP_TIMEOUT),
    Effect.orElseSucceed((): ArtistPhotoRecord => ({ outcome: "failed", checkedAt: Date.now() })),
  );

/**
 * What the last run that got through every artist due left: no photo is due until an artist newer
 * than [newestArtist] is in the Library or [retryAt] comes. Null when one may be: no run ended
 * yet, photos were deleted since, or some artists were left for the next run.
 */
let settled: { readonly newestArtist: number; readonly retryAt: number } | null = null;
/** Moves each time saved photos are deleted, so a run going on then settles nothing. */
let deletions = 0;

/** Saved photos were deleted (`forgetArtwork`): the next run reads what is left. */
export const artistPhotosExpired = (): void => {
  deletions++;
  settled = null;
};

/** Reads the cached photos, so artists show them with no request. */
export const loadArtistPhotos = Effect.gen(function* () {
  const saved = yield* (yield* LibraryStore).listArtistPhotos;
  photos.update((current) => keepArtistPhotos(current, saved));
});

/**
 * Looks up every artist that is due (new ones, and misses whose retry time
 * has come) unless downloads are off. With no artist added (by a scan, a download, a tag edit
 * or a sync) and no retry due since the last run, it only reads the newest artist's id.
 * Interrupt it to stop all requests.
 */
export const downloadArtistPhotos = Effect.gen(function* () {
  if (!artistPhotosEnabled()) return;
  const store = yield* LibraryStore;
  if (
    settled !== null &&
    Date.now() < settled.retryAt &&
    (yield* store.newestArtist) <= settled.newestArtist
  )
    return;
  const before = deletions;
  settled = null;
  yield* loadArtistPhotos;
  const { due, newestArtist, retryAt } = yield* store.artistPhotoLookups;
  let next = retryAt;
  let failures = 0;
  const found = yield* Effect.forEach(
    due,
    (artist) =>
      Effect.gen(function* () {
        if (artistPhotosUnreachable(failures)) {
          next = -Infinity;
          return null;
        }
        const record = yield* lookUp(artist);
        failures = failuresInARow(failures, record.outcome);
        next = Math.min(next, artistPhotoRetryAt(record));
        yield* store.recordArtistPhoto(artist.key, record);
        return record.outcome === "found"
          ? {
              key: artist.key,
              path: record.path,
              thumbPath: record.thumbPath,
              revision: record.checkedAt,
            }
          : null;
      }),
    { concurrency: CONCURRENCY },
  );
  const updates = found.filter((photo): photo is NonNullable<typeof photo> => photo !== null);
  publishArtistPhotoBatch(updates, photos.update);
  if (before === deletions) settled = { newestArtist, retryAt: next };
});

/** Deletes every downloaded photo and forgets every lookup; artists show album artwork again. */
export const clearArtistPhotos = Effect.gen(function* () {
  const store = yield* LibraryStore;
  photos.set(new Map());
  yield* Effect.promise(forgetPortraits);
  // Files left behind are overwritten if the photo is downloaded again.
  yield* Effect.tryPromise(() => WaveNative.clearArtistPhotos()).pipe(Effect.ignore);
  yield* store.clearArtistPhotos;
}).pipe(Effect.ensuring(Effect.sync(artistPhotosExpired)));
