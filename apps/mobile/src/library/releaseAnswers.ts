import {
  releaseAnswerKey,
  releaseTagDate,
  typedReleaseDateOf,
  type ReleaseKeySong,
} from "@wave/core";

import { Storage } from "expo-sqlite/kv-store";
import { useSyncExternalStore } from "react";

import {
  deleteReleaseAnswer,
  importReleaseAnswers,
  releaseAnswerMigrationComplete,
  markReleaseAnswerMigrationComplete,
  saveReleaseAnswer,
  selectReleaseAnswers,
} from "@wave/client/db/releaseDates";
import type { LibraryDatabase } from "@wave/client";
import { replayRead, type ReadConnection } from "@wave/client/db/offThreadReads";

import { releaseAnswerStore } from "./releaseAnswerStore";

import { typedReleaseDates } from "./typedReleaseDates";

/**
 * The lookup's answers, by song (Core's `releaseAnswerKey`): provenance and durable retry
 * deadlines. A YT Music entry's date lives only here until the song is downloaded.
 */
const answers = releaseAnswerStore(Storage);
export const initializeReleaseAnswers = async (db: LibraryDatabase, reads?: ReadConnection) =>
  answers.attach({
    read: async (keys) => {
      if (reads === undefined) return selectReleaseAnswers(db, keys);
      return (
        await replayRead(
          reads,
          (reader) => selectReleaseAnswers(reader, keys),
          () => performance.now(),
        )
      ).value;
    },
    migrationComplete: () => releaseAnswerMigrationComplete(db),
    markMigrationComplete: () => markReleaseAnswerMigrationComplete(db),
    save: (key, answer) => saveReleaseAnswer(db, key, answer),
    remove: (key) => deleteReleaseAnswer(db, key),
    import: (entries) => importReleaseAnswers(db, entries),
  });
export const releaseAnswers = {
  ...answers,
  useValue: () => useSyncExternalStore(answers.subscribe, answers.get),
};

/**
 * The date a download of [song] writes into its new file: one the owner typed, else a
 * first-release date the lookup found (Core's `releaseTagDate`).
 */
export const downloadReleaseDate = (song: ReleaseKeySong): string | null =>
  typedReleaseDateOf(typedReleaseDates.get(), song) ??
  releaseTagDate({
    answer: releaseAnswers.read(releaseAnswerKey(song)),
    held: null,
    hasFile: true,
  });
