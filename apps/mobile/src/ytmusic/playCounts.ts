/**
 * The phone's YouTube play counts (#2113): every YT Music answer that lists
 * songs (search, artist pages, playlists, radios, Related) hands them here
 * (`YtMusic`'s layer), and their counts are written on a free turn in one
 * write (`playCountNotes`), so a read never waits on it. No request is made
 * for a count.
 */
import { playCountNotes } from "@wave/client/playCountNotes";
import type { YtPlayCount } from "@wave/core";
import * as Effect from "effect/Effect";

import { whenFree } from "@/lib/backgroundWork";

/** Writes [counts] through the app's `LibraryStore`; a write that can't be made is left out. */
const write = (counts: readonly YtPlayCount[]): void => {
  // Loaded when first written: the runtime builds `YtMusic`, which notes counts here.
  void Promise.all([import("@/library/runtime"), import("@/library/LibraryStore")]).then(
    ([{ appRuntime }, { LibraryStore }]) =>
      appRuntime.runPromise(
        Effect.flatMap(LibraryStore, (store) => store.addPlayCounts(counts)).pipe(Effect.ignore),
      ),
  );
};

/** Notes the counts the songs of one answer carry. */
export const notePlayCounts = playCountNotes({
  now: Date.now,
  later: (run) => void whenFree(run, "YouTube play counts"),
  write,
});
