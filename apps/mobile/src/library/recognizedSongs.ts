import {
  readRecognizeMatch,
  writeRecognizeMatch,
  type RecognizeMatch,
  type RecognizeResult,
  type RecognizedSong,
} from "@wave/core";
import type { SongRow } from "@wave/client";
import type { RecognizedSongRow } from "@wave/client/db/recognizedSongs";
import { makeExternalStore } from "@wave/client/externalStore";
import * as Effect from "effect/Effect";
import { useEffect, useSyncExternalStore } from "react";

import { appLog } from "@/log/appLog";
import type { NativeYtSong } from "@/native/waveYtMusic";

import { LibraryStore, type LibraryStoreError } from "./LibraryStore";
import { appRuntime } from "./runtime";

/** Where Recognized songs opens: the Library entry and the Recognize card's link. */
export const RECOGNIZED_SONGS_PATH = "/library/recognized";

/** A kept match as Recognized songs shows it (docs/spec.md, "Recognize"). */
export interface RecognizedSongEntry {
  readonly id: number;
  /** When the match arrived, in milliseconds since the epoch. */
  readonly at: number;
  readonly match: RecognizeMatch<NativeYtSong>;
  /** Its Library song's cover files, while that song is there. */
  readonly files: RecognizedSongRow["files"];
}

/** The kept matches, newest first; null until first read. This phone only, never synced. */
const kept = makeExternalStore<readonly RecognizedSongEntry[] | null>(null);

/** A row whose text no `writeRecognizeMatch` wrote is left out. */
const entriesOf = (rows: readonly RecognizedSongRow[]): readonly RecognizedSongEntry[] =>
  rows.flatMap((row) => {
    const match = readRecognizeMatch<NativeYtSong>(row.match);
    return match === null ? [] : [{ id: row.id, at: row.at, match, files: row.files }];
  });

/** The last read or write started: an earlier one's answer never replaces a later one's. */
let latest = 0;

const run = (
  what: string,
  effect: Effect.Effect<readonly RecognizedSongRow[], LibraryStoreError, LibraryStore>,
): Promise<void> => {
  const current = ++latest;
  return appRuntime
    .runPromise(effect)
    .then((rows) => {
      if (current === latest) kept.set(entriesOf(rows));
    })
    .catch((error: unknown) => {
      appLog("warn", "WaveRecognize", `Couldn't ${what} recognized songs: ${String(error)}`);
    });
};

/** The first read, until it has answered; a read that failed is tried again at the next use. */
let loading: Promise<void> | null = null;
const load = (): Promise<void> =>
  (loading ??= run(
    "read",
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    LibraryStore.use((store) => store.listRecognizedSongs),
  ).then(() => {
    if (kept.get() === null) loading = null;
  }));

/**
 * Keeps a match the moment its session settles: what Shazam named and what it resolved to
 * (null when the lookup was cancelled), stored as Core's `writeRecognizeMatch` writes it.
 */
export const keepRecognizedMatch = (
  song: RecognizedSong,
  result: RecognizeResult<SongRow, NativeYtSong> | null,
): void => {
  const match = writeRecognizeMatch(song, result);
  const trackId = result?.kind === "library" ? result.track.id : null;
  void run(
    "keep",
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    LibraryStore.use((store) => store.keepRecognizedSong(match, Date.now(), trackId)),
  );
};

/** Takes match [id] off the list (a row's Remove). */
export const removeRecognizedSong = (id: number): void => {
  kept.update((list) => list?.filter((entry) => entry.id !== id) ?? null);
  void run(
    "remove",
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    LibraryStore.use((store) => store.removeRecognizedSong(id)),
  );
};

/** Takes every match off the list (Clear history, once confirmed). */
export const clearRecognizedSongs = (): void => {
  kept.set([]);
  void run(
    "clear",
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    LibraryStore.use((store) => store.clearRecognizedSongs),
  );
};

/** The kept matches, newest first, read first if they haven't been; null until they are. */
export const useRecognizedSongs = (): readonly RecognizedSongEntry[] | null => {
  useEffect(() => {
    void load();
  }, []);
  return useSyncExternalStore(kept.subscribe, kept.get);
};
