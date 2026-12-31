import {
  releaseAnswerKey,
  releaseTagDate,
  typedReleaseDateOf,
  type ReleaseKeySong,
} from "@wave/core";

import { openDatabaseAsync } from "expo-sqlite";
import { Storage } from "expo-sqlite/kv-store";
import { useSyncExternalStore } from "react";

import {
  deleteReleaseAnswer,
  importReleaseAnswers,
  releaseAnswerMigrationComplete,
  markReleaseAnswerMigrationComplete,
  saveReleaseAnswer,
  selectReleaseAnswer,
  selectReleaseAnswers,
} from "@wave/client/db/releaseDates";
import type { LibraryDatabase } from "@wave/client";
import { replayRead, type ReadConnection } from "@wave/client/db/offThreadReads";

import { freeTurn, namedAsyncWork } from "@/lib/backgroundWork";

import { LEGACY_ANSWER_PREFIX, LEGACY_ANSWERS, releaseAnswerStore } from "./releaseAnswerStore";

import { typedReleaseDates } from "./typedReleaseDates";

/** The old key-value rows of answers: the aggregate and the per-key ones. */
const LEGACY_ROWS = "key = ? OR key GLOB ?";
const LEGACY_PARAMS = [LEGACY_ANSWERS, `${LEGACY_ANSWER_PREFIX}*`];
/**
 * The lookup's answers, by song (Core's `releaseAnswerKey`): provenance and durable retry
 * deadlines. A YT Music entry's date lives only here until the song is downloaded.
 */
const answers = releaseAnswerStore({
  readLegacyAsync: async (after, limit) => {
    // Through Storage first, which makes its table on a phone that never wrote a setting.
    if (after === null) await Storage.getItemAsync(LEGACY_ANSWERS);
    // Storage's own connection (expo-sqlite shares one per file, counting its users), read off
    // the JS thread a page a query, by the primary key: a `getItemAsync` per old key was
    // thousands of calls (#2397).
    const kv = await openDatabaseAsync("ExpoSQLiteStorage");
    try {
      const rows = await kv.getAllAsync<{ key: string; value: string | null }>(
        `SELECT key, value FROM storage WHERE (${LEGACY_ROWS}) AND key > ? ORDER BY key LIMIT ?`,
        [...LEGACY_PARAMS, after ?? "", limit],
      );
      return rows.map(({ key, value }) => [key, value] as const);
    } finally {
      await kv.closeAsync();
    }
  },
  removeLegacyAsync: async () => {
    // Storage's own connection again: a separate one, as `multiRemove` opens, locked Storage out
    // (#2381). One statement, not a delete per key.
    const kv = await openDatabaseAsync("ExpoSQLiteStorage");
    try {
      await kv.runAsync(`DELETE FROM storage WHERE ${LEGACY_ROWS}`, LEGACY_PARAMS);
    } finally {
      await kv.closeAsync();
    }
  },
});
/**
 * Attaches the answers to the Library database, the first start after an update moving the old
 * ones in; named in the JS block log, so its blocks are not put down to the startup job whose
 * turn came last (#2397).
 */
export const initializeReleaseAnswers = async (db: LibraryDatabase, reads: ReadConnection) =>
  namedAsyncWork("Release answers' start", () =>
    answers.attach({
      read: async (keys) =>
        (
          await replayRead(
            reads,
            (reader) => selectReleaseAnswers(reader, keys),
            () => performance.now(),
            undefined,
            "Library read: read the release answers",
          )
        ).value,
      readNow: (key) => selectReleaseAnswer(db, key),
      migrationComplete: () => releaseAnswerMigrationComplete(db),
      markMigrationComplete: () => markReleaseAnswerMigrationComplete(db),
      save: (key, answer) => saveReleaseAnswer(db, key, answer),
      remove: (key) => deleteReleaseAnswer(db, key),
      import: (entries) => importReleaseAnswers(db, entries),
      freeTurn: () => freeTurn("Release answers' start"),
    }),
  );
export const releaseAnswers = {
  ...answers,
  useValue: () => useSyncExternalStore(answers.subscribe, answers.get),
};

/**
 * The date a download of [song] writes into its new file: one the owner typed, else a
 * first-release date the lookup found (Core's `releaseTagDate`).
 */
export const downloadReleaseDate = (song: ReleaseKeySong): string | null => {
  const key = releaseAnswerKey(song);
  return (
    typedReleaseDateOf(typedReleaseDates.get(), song, key) ??
    releaseTagDate({ answer: releaseAnswers.readOne(key), held: null, hasFile: true })
  );
};
