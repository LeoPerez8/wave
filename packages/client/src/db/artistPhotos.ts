/**
 * Artist photos downloaded from an online service: which artists to look up
 * (Core's `artistPhotoLookups`), each lookup's outcome, and the saved files.
 * Kept free of Expo so the store tests run it against a real SQLite.
 */
import { artistPhotoLookups, artistPhotoRetryAt, type ArtistPhotoCheck } from "@wave/core";
import { max } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";

/** An artist whose photo to look up, with the name to search. */
export interface ArtistPhotoLookup {
  readonly key: string;
  readonly name: string;
  readonly query: string;
}

/** A downloaded photo, by artist key. */
export interface ArtistPhotoRow {
  readonly key: string;
  readonly path: string;
  readonly thumbPath: string;
  /**
   * When the photo was saved: a photo fetched again keeps its paths (they're named by the
   * artist), so views key their cached image on this too.
   */
  readonly revision: number;
}

/** A lookup's outcome to record; a found photo comes with its files. */
export type ArtistPhotoRecord =
  | (ArtistPhotoCheck & {
      readonly outcome: "found";
      readonly path: string;
      readonly thumbPath: string;
    })
  | (ArtistPhotoCheck & { readonly outcome: "unmatched" | "failed" });

/** What a run over the artists' photos starts from. */
export interface ArtistPhotoLookups {
  /** The library's artists whose photo is due, in the Library's order. */
  readonly due: readonly ArtistPhotoLookup[];
  /** When the first of the others is due again (a miss's retry time); Infinity for none. */
  readonly retryAt: number;
  /** The newest artist these were chosen from (`selectNewestArtist`). */
  readonly newestArtist: number;
}

/**
 * The id of the artist added last, 0 for none. Ids are never given twice, so none was added since
 * an earlier answer unless this one is higher.
 */
export const selectNewestArtist = (db: LibraryDatabase): number =>
  db
    .select({ id: max(schema.artists.id) })
    .from(schema.artists)
    .get()?.id ?? 0;

/** The library's artists whose photo is due at [now], and when the next ones are. */
export const selectArtistPhotoLookups = (db: LibraryDatabase, now: number): ArtistPhotoLookups => {
  const { artists, artistPhotos } = schema;
  const checks = new Map<string, ArtistPhotoCheck>(
    db
      .select({
        key: artistPhotos.artistKey,
        outcome: artistPhotos.outcome,
        checkedAt: artistPhotos.checkedAt,
      })
      .from(artistPhotos)
      .all()
      .map(({ key, ...check }) => [key, check]),
  );
  const library = db
    .select({ key: artists.key, name: artists.name })
    .from(artists)
    .orderBy(artists.sort, artists.id)
    .all();
  const due = artistPhotoLookups(library, checks, now);
  const dueKeys = new Set(due.map(({ key }) => key));
  let retryAt = Infinity;
  for (const { key } of library) {
    const check = checks.get(key);
    if (check !== undefined && !dueKeys.has(key))
      retryAt = Math.min(retryAt, artistPhotoRetryAt(check));
  }
  return { due, retryAt, newestArtist: selectNewestArtist(db) };
};

/** Records how [artistKey]'s lookup went, replacing any earlier one. */
export const recordArtistPhoto = (
  db: LibraryDatabase,
  artistKey: string,
  record: ArtistPhotoRecord,
): void => {
  const row = {
    outcome: record.outcome,
    checkedAt: record.checkedAt,
    path: record.outcome === "found" ? record.path : null,
    thumbPath: record.outcome === "found" ? record.thumbPath : null,
  };
  db.insert(schema.artistPhotos)
    .values({ artistKey, ...row })
    .onConflictDoUpdate({ target: schema.artistPhotos.artistKey, set: row })
    .run();
};

/** Every downloaded photo. */
export const selectArtistPhotos = (db: LibraryDatabase): ArtistPhotoRow[] => {
  const { artistPhotos } = schema;
  return db
    .select({
      key: artistPhotos.artistKey,
      path: artistPhotos.path,
      thumbPath: artistPhotos.thumbPath,
      revision: artistPhotos.checkedAt,
    })
    .from(artistPhotos)
    .all()
    .flatMap(({ key, path, thumbPath, revision }) =>
      path === null || thumbPath === null ? [] : [{ key, path, thumbPath, revision }],
    );
};

/** Forgets every photo and every miss (the files are deleted separately). */
export const clearArtistPhotos = (db: LibraryDatabase): void => {
  db.delete(schema.artistPhotos).run();
};
