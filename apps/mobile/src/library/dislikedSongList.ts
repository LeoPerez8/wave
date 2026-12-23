import type { SongRow } from "@wave/client";
import { dislikedSongRows, type DislikedSongRow, type ListedDislike } from "@wave/core";
import { useEffect, useMemo, useState } from "react";

import { useDislikedSongs } from "./dislikes";
import { onLibraryChange } from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";
import { appRuntime } from "./runtime";

type Listed = ListedDislike<SongRow>;

/** How long the page waits for more Library changes before it reads its songs again. */
const LIBRARY_SETTLES_MS = 500;

/**
 * The disliked songs as last read, kept for the session so Settings ›
 * Disliked songs opens on them (#1352): one row per dislike with its Library
 * song and saved cover, which the page's own read replaces; `readyScreens.ts` reads it at startup.
 */
let keptList: readonly Listed[] | null = null;

/** Reads the disliked songs, keeping what it read for the page's next opening. */
export const readDislikedSongs = (): Promise<readonly Listed[]> =>
  appRuntime
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    .runPromise(LibraryStore.use((store) => store.listedDislikes))
    .then((read) => {
      keptList = read;
      return read;
    });

/**
 * Settings › Disliked songs' rows (Core's `dislikedSongRows`): the dislikes
 * the store keeps, the newest first, read again whenever the disliked songs
 * or the Library's change (a missing one's file arrives). A dislike removed on the page leaves its row at once, ahead of the
 * read. Null until the first read ends, so the page doesn't say there are
 * none while it doesn't know.
 */
export const useDislikedSongList = (): readonly DislikedSongRow<SongRow>[] | null => {
  const disliked = useDislikedSongs();
  // The page opens on the list last read (#1352), then shows this visit's read in place.
  const [songs, setSongs] = useState<readonly Listed[] | null>(() => keptList);
  useEffect(() => {
    let current = true;
    let waiting: ReturnType<typeof setTimeout> | undefined;
    const read = (): void => {
      waiting = undefined;
      void readDislikedSongs().then(
        (listed) => {
          if (current) setSongs(listed);
        },
        () => {
          // A failed read lists none, as a failed read of the set does.
          if (current) setSongs((known) => known ?? []);
        },
      );
    };
    read();
    const stop = onLibraryChange(({ kind }) => {
      if (kind === "tracks") waiting ??= setTimeout(read, LIBRARY_SETTLES_MS);
    });
    return () => {
      current = false;
      clearTimeout(waiting);
      stop();
    };
  }, [disliked]);
  return useMemo(
    () => (songs === null ? null : dislikedSongRows(songs, disliked)),
    [songs, disliked],
  );
};
