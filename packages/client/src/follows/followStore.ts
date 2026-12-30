/**
 * What the Follows checks and Home's follow cards read and save, as the phone's Library store
 * and the desktop both give it. The checks and the cards are written once over it.
 */
import type { FollowedArtist, FollowLevel, FollowRelease } from "@wave/core";
import * as Effect from "effect/Effect";
import type { LibraryDatabase } from "../db/database.ts";
import {
  followReleaseListening,
  readArtistReleases,
  readFollowReleases,
  readReleaseDeezerIds,
  saveFollowReleases,
  type FollowReleaseCache,
} from "../db/followReleases.ts";
import { saveFollow, selectFollow, selectFollows, type FollowTarget } from "../db/follows.ts";
import { readFollowShows, saveFollowShows, type FollowShowCacheRow } from "../db/followShows.ts";

export interface FollowStore<E = unknown> {
  readonly listFollows: Effect.Effect<readonly FollowedArtist[], E>;
  readonly getFollow: (name: string) => Effect.Effect<FollowedArtist | null, E>;
  readonly setFollow: (target: FollowTarget, level: FollowLevel) => Effect.Effect<void, E>;
  readonly artistReleases?: (
    key: string,
  ) => Effect.Effect<ReturnType<typeof readArtistReleases>, E>;
  readonly followReleaseCache: Effect.Effect<FollowReleaseCache, E>;
  /** Replaces [key]'s kept releases; [deezerId], when given, is kept with them. */
  readonly saveFollowReleases: (
    key: string,
    releases: readonly FollowRelease[],
    checkedAt: number,
    deezerId?: number,
  ) => Effect.Effect<void, E>;
  /** The Deezer artist ids release lookups found, by artist key (`artistReleasesLookup`). */
  readonly releaseDeezerIds?: Effect.Effect<ReadonlyMap<string, number>, E>;
  readonly followReleaseListening: (
    releases: readonly FollowRelease[],
  ) => Effect.Effect<ReturnType<typeof followReleaseListening>, E>;
  readonly followShowCache: Effect.Effect<ReturnType<typeof readFollowShows>, E>;
  readonly saveFollowShows: (row: FollowShowCacheRow) => Effect.Effect<void, E>;
}

/** The store straight over [db]; [saved] hears each follow a check changed (it waits to sync). */
export const databaseFollowStore = (
  db: LibraryDatabase,
  { saved }: { readonly saved?: () => void } = {},
): FollowStore<never> & {
  readonly releaseDeezerIds: Effect.Effect<ReadonlyMap<string, number>>;
} => ({
  listFollows: Effect.sync(() => selectFollows(db)),
  getFollow: (name) => Effect.sync(() => selectFollow(db, name)),
  setFollow: (target, level) =>
    Effect.sync(() => {
      if (saveFollow(db, target, level, Date.now())) saved?.();
    }),
  artistReleases: (key) => Effect.sync(() => readArtistReleases(db, key)),
  followReleaseCache: Effect.sync(() => readFollowReleases(db)),
  saveFollowReleases: (key, releases, checkedAt, deezerId) =>
    Effect.sync(() => saveFollowReleases(db, key, releases, checkedAt, deezerId)),
  releaseDeezerIds: Effect.sync(() => readReleaseDeezerIds(db)),
  followReleaseListening: (releases) => Effect.sync(() => followReleaseListening(db, releases)),
  followShowCache: Effect.sync(() => readFollowShows(db)),
  saveFollowShows: (row) => Effect.sync(() => saveFollowShows(db, row)),
});
