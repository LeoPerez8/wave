/**
 * Updated Genres (docs/spec/updated-genres.md): the genres Wave replaced on its own, as Library
 * Health lists them at the end of its page, newest first, each with Undo. The list is kept in
 * memory: read off the tap path as Wave starts, after each replacement and Undo, and on opening
 * when the Library changed since (a song renamed, or its file gone).
 */
import type { UpdatedGenre } from "@wave/client/db/genreChanges";
import { makeExternalStore } from "@wave/client/externalStore";
import * as Effect from "effect/Effect";
import { useSyncExternalStore } from "react";

import { whenFree } from "@/lib/backgroundWork";
import { currentLocalisation } from "@/localisation/localisation";
import { appLog } from "@/log/appLog";
import { WaveNative } from "@/native/waveNative";
import { showToast } from "@/overlay/toast";

import { createGenreUpdates, type GenreReplaced } from "./genreUpdatesRun";
import { onLibraryChange } from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";
import { writeSongGenres } from "./lyricsAndGenre";
import { appRuntime } from "./runtime";

const TAG = "LibraryHealth";

const store = <A>(
  use: (library: LibraryStore["Service"]) => Effect.Effect<A, unknown>,
): Promise<A> =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use(use));

/** The genres Wave replaced, newest first; the canvas sets them. */
export const updatedGenres = makeExternalStore<readonly UpdatedGenre[]>([]);

export const useUpdatedGenres = (): readonly UpdatedGenre[] =>
  useSyncExternalStore(updatedGenres.subscribe, updatedGenres.get);

const updates = createGenreUpdates({
  changes: {
    start: (change) => store((library) => library.startGenreChange(change)),
    end: (trackId, state) => store((library) => library.endGenreChange(trackId, state)),
    fail: (trackId, at, why) => store((library) => library.failGenreChange(trackId, at, why)),
    startUndo: (trackId) => store((library) => library.startGenreUndo(trackId)),
    unsettled: () => store((library) => library.unsettledGenreChanges),
  },
  read: async (path) => (await WaveNative.songGenres?.(path)) ?? null,
  write: (path, genres, expected, undo) =>
    appRuntime.runPromise(writeSongGenres(path, genres, expected, undo)),
  now: Date.now,
});

let stale = true;
/** Counts what makes a read under way old: another one, or an Undo. */
let turn = 0;

const readUpdatedGenres = async (): Promise<void> => {
  turn += 1;
  const mine = turn;
  stale = false;
  try {
    const read = await store((library) => library.updatedGenres);
    if (mine === turn) updatedGenres.set(read);
  } catch (error) {
    stale = true;
    appLog("warn", TAG, `Couldn't read the genres replaced: ${String(error)}`);
  }
};

const readWhenFree = (): void => {
  whenFree(() => void readUpdatedGenres(), "updatedGenres");
};

/** Wave starts: what a kill left halfway is settled, then the list is read. */
export const startGenreUpdates = (): void => {
  onLibraryChange(() => {
    stale = true;
  });
  void updates
    .settle()
    .catch((error: unknown) =>
      appLog("warn", TAG, `Couldn't settle the genres replaced: ${String(error)}`),
    )
    .finally(readWhenFree);
};

/** Library Health opens: the list is read again, off the tap path, if the Library changed since. */
export const ensureUpdatedGenres = (): void => {
  if (stale) readWhenFree();
};

/** The last genre Wave replaced, and when. */
let lastReplaced = { trackId: -1, at: 0 };

/** Whether [trackId]'s genre is the last one replaced, at or after [since]: its row just changed. */
export const genreReplacedSince = (trackId: number, since: number): boolean =>
  lastReplaced.trackId === trackId && lastReplaced.at >= since;

/**
 * Replaces a song's genre with the one Library Health offers. Null on an APK that can't replace
 * only the genre the offer was made against.
 */
export const replaceGenre =
  WaveNative.replaceGenres === undefined
    ? null
    : async (song: Parameters<typeof updates.replace>[0]): Promise<GenreReplaced> => {
        const replaced = await updates.replace(song);
        if (replaced === "replaced") {
          lastReplaced = { trackId: song.id, at: Date.now() };
          readWhenFree();
        }
        return replaced;
      };

/**
 * Undo: the song has its old genre again (or the one something else gave it since), and Wave never
 * replaces it. It leaves the list at once;
 * a file that couldn't be written brings it back, and the toast says so.
 */
export const undoGenreUpdate = (trackId: number): void => {
  turn += 1;
  updatedGenres.set(updatedGenres.get().filter((song) => song.trackId !== trackId));
  void updates
    .undo(trackId)
    .catch((error: unknown) => {
      appLog("warn", TAG, `Couldn't undo a genre: ${String(error)}`);
      return false;
    })
    .then((undone) => {
      if (!undone)
        void showToast(currentLocalisation().strings.libraryHealth.genreUpdates.couldntUndo);
    })
    .finally(readWhenFree);
};
