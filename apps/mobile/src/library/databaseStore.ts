import { countTracks } from "@wave/client/db/libraryQueries";
import * as Effect from "effect/Effect";
import {
  libraryCounts,
  libraryScale,
  type LibraryCounts,
  type LibraryScale,
} from "@wave/client/db/counts";
import { optimizeDatabase } from "@wave/client/db/connection";
import type { LibraryStoreAccess, LibraryStoreError } from "./libraryStoreAccess.ts";

/** The Library store's counts of the whole Library, and SQLite's own upkeep. */
export interface DatabaseStore {
  readonly countTracks: Effect.Effect<number, LibraryStoreError>;
  /** How many items each Library entry holds, for the Library tab. */
  readonly countLibrary: Effect.Effect<LibraryCounts, LibraryStoreError>;
  /** How big the Library is, for a perf build's run metadata (docs/performance/README.md). */
  readonly measureScale: Effect.Effect<LibraryScale, LibraryStoreError>;
  /**
   * Lets SQLite refresh its planner statistics, sampling a bounded number of rows: those
   * it lacks once Wave has `opened` (after migrations), and those this session's reads
   * made stale when `leaving` for the background (`optimizeDatabase`).
   */
  readonly optimize: (when: "opened" | "leaving") => Effect.Effect<void, LibraryStoreError>;
}

/** The database's part of the Library store, over its shared reads and writes. */
export const databaseStore = ({ db, attempt, writeAttempt }: LibraryStoreAccess): DatabaseStore => {
  return {
    optimize: (when) => writeAttempt("optimize the database", () => optimizeDatabase(db, when)),

    countTracks: attempt("count tracks", (db) => countTracks(db)),

    countLibrary: attempt("count the library", (db) => libraryCounts(db)),
    measureScale: attempt("measure the library", (db) => libraryScale(db)),
  };
};
