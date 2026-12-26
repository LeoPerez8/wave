/**
 * The genres Wave replaced on its own (`schema.genreChanges`), with what each file had before, for
 * Library Health's Updated Genres and its Undo. A change is kept before its file is written, so a
 * process killed at any moment leaves a row that says what was under way (`unsettledGenreChanges`).
 * Kept free of Expo so the store tests run it against a real SQLite (`testDatabase.ts`).
 */
import { and, desc, eq, inArray, type SQL } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { sameGenres, trackGenres } from "./genreClassifications.ts";
import * as schema from "./schema.ts";
import { filePath, hasFile, selectLibraryHealthSongs } from "./tracks.ts";

const { genreChanges, tracks } = schema;

/** A genre Wave replaced on its own, as Updated Genres lists it. */
export interface UpdatedGenre {
  readonly trackId: number;
  readonly title: string;
  readonly artist: string;
  readonly before: readonly string[];
  readonly after: string;
}

/** A change a killed process left halfway: the replacement or its Undo. */
export interface UnsettledGenreChange {
  readonly trackId: number;
  readonly path: string;
  readonly state: "replacing" | "undoing";
  readonly before: readonly string[];
  readonly after: string;
}

/** What a batch needs to know of the songs' changes: whether it failed, and when. */
export const genreChangesOf = (
  db: LibraryDatabase,
  ids?: readonly number[],
): Map<number, { readonly failed: boolean; readonly at: number }> => {
  const { trackId, state, changedAt } = genreChanges;
  const read = (only?: SQL) =>
    db.select({ trackId, state, changedAt }).from(genreChanges).where(only).all();
  const rows =
    ids === undefined ? read() : chunks(ids).flatMap((some) => read(inArray(trackId, some)));
  return new Map(
    rows.map((row) => [row.trackId, { failed: row.state === "failed", at: row.changedAt }]),
  );
};

/**
 * Keeps that the genres [before], read from the song's file, are about to be replaced with [after].
 * False, keeping nothing, when that isn't what is offered: the file has other genres than the ones
 * the offer was made against, the offer is another one now, or Wave already replaced this song's.
 */
export const startGenreChange = (
  db: LibraryDatabase,
  {
    trackId,
    before,
    after,
    at,
  }: {
    readonly trackId: number;
    readonly before: readonly string[];
    readonly after: string;
    readonly at: number;
  },
): boolean =>
  db.transaction((tx) => {
    const own = trackGenres(tx, trackId);
    const offer = selectLibraryHealthSongs(tx, [trackId])[0]?.genreReplacement;
    if (own === null || offer !== after || !sameGenres(own, before)) return false;
    const kept = tx.select().from(genreChanges).where(eq(genreChanges.trackId, trackId)).get();
    if (kept !== undefined && kept.state !== "failed") return false;
    const row = { state: "replacing" as const, before, after, changedAt: at };
    tx.insert(genreChanges)
      .values({ trackId, ...row })
      .onConflictDoUpdate({ target: genreChanges.trackId, set: row })
      .run();
    return true;
  });

/** The change of [trackId] under way ended: the file has the new genre, or its old ones back. */
export const endGenreChange = (
  db: LibraryDatabase,
  trackId: number,
  state: "replaced" | "undone",
): void => {
  db.update(genreChanges).set({ state }).where(eq(genreChanges.trackId, trackId)).run();
};

/**
 * The genre of [trackId] couldn't be replaced at [at]: it rests before Wave tries again. One
 * already replaced, or undone, stays so.
 */
export const failGenreChange = (db: LibraryDatabase, trackId: number, at: number): void => {
  // Gone from the Library meanwhile.
  if (trackGenres(db, trackId) === null) return;
  const row = { state: "failed" as const, before: null, after: null, changedAt: at };
  db.insert(genreChanges)
    .values({ trackId, ...row })
    .onConflictDoUpdate({
      target: genreChanges.trackId,
      set: row,
      setWhere: inArray(genreChanges.state, ["replacing", "failed"]),
    })
    .run();
};

/** The replacement of [trackId] wasn't tried after all (no room): it is due again. */
export const forgetGenreChange = (db: LibraryDatabase, trackId: number): void => {
  db.delete(genreChanges)
    .where(and(eq(genreChanges.trackId, trackId), eq(genreChanges.state, "replacing")))
    .run();
};

/** Undo starts: the file and genres to write back. Null when [trackId] has no change to undo. */
export const startGenreUndo = (
  db: LibraryDatabase,
  trackId: number,
): { readonly path: string; readonly before: readonly string[] } | null =>
  db.transaction((tx) => {
    const change = tx
      .select({ path: filePath, before: genreChanges.before })
      .from(genreChanges)
      .innerJoin(tracks, eq(tracks.id, genreChanges.trackId))
      .where(and(eq(genreChanges.trackId, trackId), eq(genreChanges.state, "replaced"), hasFile))
      .get();
    if (change === undefined || change.before === null) return null;
    tx.update(genreChanges)
      .set({ state: "undoing" })
      .where(eq(genreChanges.trackId, trackId))
      .run();
    return { path: change.path, before: change.before };
  });

/** What killed processes left halfway, of files still in the Library. */
export const unsettledGenreChanges = (db: LibraryDatabase): UnsettledGenreChange[] =>
  db
    .select({
      trackId: genreChanges.trackId,
      path: filePath,
      state: genreChanges.state,
      before: genreChanges.before,
      after: genreChanges.after,
    })
    .from(genreChanges)
    .innerJoin(tracks, eq(tracks.id, genreChanges.trackId))
    .where(and(inArray(genreChanges.state, ["replacing", "undoing"]), hasFile))
    .all()
    .flatMap(({ state, before, after, ...change }) =>
      (state === "replacing" || state === "undoing") && before !== null && after !== null
        ? [{ ...change, state, before, after }]
        : [],
    );

/** The genres Wave replaced and nobody undid, of files still in the Library, newest first. */
export const selectUpdatedGenres = (db: LibraryDatabase): UpdatedGenre[] =>
  db
    .select({
      trackId: genreChanges.trackId,
      title: tracks.title,
      artist: tracks.artistCredit,
      before: genreChanges.before,
      after: genreChanges.after,
    })
    .from(genreChanges)
    .innerJoin(tracks, eq(tracks.id, genreChanges.trackId))
    .where(and(eq(genreChanges.state, "replaced"), hasFile))
    .orderBy(desc(genreChanges.changedAt), desc(genreChanges.trackId))
    .all()
    .flatMap(({ before, after, ...song }) =>
      before === null || after === null ? [] : [{ ...song, before, after }],
    );
