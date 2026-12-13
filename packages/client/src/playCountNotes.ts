/**
 * Noting YouTube play counts (#2113) as answers come in, on the phone and the
 * desktop: each answer's counts (Core's `ytPlayCountsSeen`) wait, merged by
 * video (`withPlayCounts`), for the next free turn, then go to the database
 * in one write. Nothing is asked for a count, and a read never waits on the
 * write or fails because of it: a write that can't be made is left out (the
 * counts are a cache).
 */
import { withPlayCounts, ytPlayCountsSeen, type YtPlayCount, type YtSong } from "@wave/core";

export interface PlayCountNotesDeps {
  readonly now: () => number;
  /** Runs [run] later, off the path of whatever read the answer (a free turn). */
  readonly later: (run: () => void) => void;
  /** Writes [counts] to the database (`addPlayCounts`); may throw. */
  readonly write: (counts: readonly YtPlayCount[]) => void;
}

/** What notes the counts of one answer's songs, seen now. */
export const playCountNotes = (
  deps: PlayCountNotesDeps,
): ((songs: Iterable<Pick<YtSong, "videoId" | "views">>) => void) => {
  let held = new Map<string, YtPlayCount>();
  let asked = false;
  const flush = () => {
    asked = false;
    const counts = [...held.values()];
    held = new Map();
    try {
      deps.write(counts);
    } catch {
      // A cache: a count that wasn't written is learned again from the next answer with it.
    }
  };
  return (songs) => {
    const seen = ytPlayCountsSeen(songs, deps.now());
    if (seen.length === 0) return;
    held = withPlayCounts(held, seen);
    if (asked) return;
    asked = true;
    deps.later(flush);
  };
};
