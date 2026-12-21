/**
 * Swapped for You (docs/spec.md, Library Health › Swapped for You): the playlist entries that
 * played a music video and now play its original, as Library Health lists them at the end of
 * its page, newest first, each with Undo. The list is read from the index (each swap is kept
 * on its entry, so it syncs) and kept in memory: read again off the tap path after a swap, an
 * Undo, or once playlist edits settle (another phone's swap or Undo).
 */
import { swapsNewestFirst, undoEntrySwap } from "@wave/core";
import type { ListedEntrySwap } from "@wave/client/db/videoOriginals";
import { makeExternalStore } from "@wave/client/externalStore";
import * as Effect from "effect/Effect";
import { useSyncExternalStore } from "react";

import { whenFree } from "@/lib/backgroundWork";
import { appLog } from "@/log/appLog";

import { LibraryStore } from "./LibraryStore";
import { onPlaylistsEdited, playlistsChanged } from "./playlists";
import { appRuntime } from "./runtime";

const TAG = "LibraryHealth";

/** The swaps, newest first; the canvas sets them too. */
export const entrySwaps = makeExternalStore<readonly ListedEntrySwap[]>([]);

export const useEntrySwaps = (): readonly ListedEntrySwap[] =>
  useSyncExternalStore(entrySwaps.subscribe, entrySwaps.get);

const run = <A>(use: (store: LibraryStore["Service"]) => Effect.Effect<A, unknown>): Promise<A> =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use(use));

/** Whether the playlists changed since the swaps were read, and whether they ever were. */
let stale = true;
let reading: Promise<void> | null = null;
let readAgain = false;

/** Reads the swaps from the index now; one read at a time (one asked meanwhile follows). */
const readSwaps = (): Promise<void> => {
  if (reading !== null) {
    readAgain = true;
    return reading;
  }
  reading = (async () => {
    do {
      readAgain = false;
      stale = false;
      try {
        entrySwaps.set(swapsNewestFirst(await run((store) => store.listEntrySwaps)));
      } catch (error) {
        stale = true;
        appLog("warn", TAG, `Couldn't read the entries swapped: ${String(error)}`);
      }
    } while (readAgain);
    reading = null;
  })();
  return reading;
};

/** Reads the swaps again on the next free turn: off the tap path. */
export const countEntrySwaps = (): void => {
  whenFree(() => void readSwaps(), "entrySwaps");
};

const QUIET_MS = 2000;
let following = false;

/**
 * Library Health opens (or starts following): the swaps are read off the tap path when the
 * playlists changed since, or were never read. The page shows what memory holds meanwhile.
 */
export const ensureEntrySwaps = (): void => {
  if (!following) {
    following = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    onPlaylistsEdited(() => {
      stale = true;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (stale) countEntrySwaps();
      }, QUIET_MS);
    });
  }
  if (stale) countEntrySwaps();
};

/**
 * Undo: the entry [entry] plays the video again, marked so no phone swaps it again. It leaves
 * the list at once; the write and the read after it go on off the tap.
 */
export const undoEntrySwapOf = (entry: string): void => {
  const swap = entrySwaps.get().find((listed) => listed.entry === entry);
  if (swap === undefined) return;
  entrySwaps.set(entrySwaps.get().filter((listed) => listed !== swap));
  const { ytSong } = undoEntrySwap(swap);
  run((store) => store.undoEntrySwap(entry, ytSong))
    .then(({ playlistIds }) => {
      if (playlistIds.length > 0) playlistsChanged(playlistIds);
    })
    .catch((error: unknown) => appLog("warn", TAG, `Couldn't undo a swap: ${String(error)}`))
    .finally(countEntrySwaps);
};
