import {
  AUTO_FIX_MS,
  AUTO_FIX_SONGS,
  FIX_SEARCH_RULES,
  PLAIN_FIX_SEARCH_RULES,
  autoFixesDue,
  carryHealthMarks,
  filledProblems,
  genreReplacementsDue,
  lookupsUnreachable,
  type AutoFixBatch,
  type AutoFixBlock,
  type AutoFixDue,
  type AutoFixEnd,
  type AutoFixSong,
  type FixProblem,
  type SongTagOutcome,
} from "@wave/core";
import type { FailedFix, LookedUp } from "@wave/client/db/fixAttempts";

import type { GenreReplaced } from "./genreUpdatesRun";
import type { HealthMarks } from "./healthMarks";

/** How fixing one song went, and the problems its services answered for. */
export interface SongFix {
  readonly outcome: SongTagOutcome;
  /**
   * What was looked up to the end, found or not. A problem whose service didn't answer isn't
   * here: it wasn't a miss.
   */
  readonly answered: readonly FixProblem[];
}

/** What one batch of automatic fixes reads, looks up and writes through. */
export interface AutoFixDeps<S extends AutoFixSong = AutoFixSong> {
  /** Why it may not go on now, or null; asked before each song. */
  readonly blocked: () => AutoFixBlock | "time" | null;
  /** The Library's files, or only those with [ids], as they are now. */
  readonly songs: (ids?: readonly number[]) => Promise<readonly S[]>;
  readonly marks: Pick<HealthMarks, "get" | "set">;
  /** Fix Song on the song's problems alone, filling what is empty; null when it was given up. */
  readonly fix: (due: AutoFixDue<S>) => Promise<SongFix | null>;
  /** Replaces the song's genre with the one offered; null when this APK can't. */
  readonly replace:
    ((song: S & { readonly genreReplacement: string }) => Promise<GenreReplaced>) | null;
  readonly keep: (lookedUp: LookedUp) => Promise<void>;
  /** Keeps what failed, which rests a day. */
  readonly keepFailed: (failed: FailedFix) => Promise<void>;
  /** Hears each song it filled something in or replaced the genre of. */
  readonly filled: (song: S) => void;
  /** The next free turn of the phone's background work. */
  readonly turn: () => Promise<void>;
  readonly now: () => number;
  /** Hears what broke when the batch ends with an error. */
  readonly broke: (cause: unknown) => void;
}

/**
 * One batch of what Wave fixes on its own (docs/spec/automatic-fixes.md): the songs missing
 * something that is due, most played first, one after another; then, once none is, those with an
 * outdated genre to replace. Each is read again just before its
 * turn, so one edited, left as is or gone since the batch was picked is seen as it is now, and
 * what it did is kept song by song, so a batch cut short loses nothing. What failed rests, unless a
 * condition stops the batch before a later song's services answer: that is no fault of its songs.
 * It never throws.
 */
export const runAutoFix = async <S extends AutoFixSong>(
  deps: AutoFixDeps<S>,
): Promise<AutoFixBatch> => {
  const done = { filled: 0, replaced: 0, notFound: 0, failed: 0 };
  const end = (ended: AutoFixEnd): AutoFixBatch => ({ ...done, ended });
  try {
    const startedAt = deps.now();
    const blocked = deps.blocked();
    if (blocked !== null) return end(blocked);
    const halted = (): AutoFixEnd | null =>
      deps.blocked() ?? (deps.now() - startedAt >= AUTO_FIX_MS ? "time" : null);
    const songs = await deps.songs();
    const due = autoFixesDue(songs, deps.marks.get(), startedAt);
    const outcomes: SongTagOutcome[] = [];
    let failures: FailedFix[] = [];
    const restFailures = async (): Promise<void> => {
      for (const failed of failures) await deps.keepFailed(failed);
      failures = [];
    };
    for (const { song: picked } of due.slice(0, AUTO_FIX_SONGS)) {
      await deps.turn();
      const [next] = autoFixesDue(await deps.songs([picked.id]), deps.marks.get(), deps.now());
      const halt = halted();
      if (halt !== null) {
        // Its own time ran out: slow failures would lead every batch.
        if (deps.blocked() === null) await restFailures();
        return end(halt);
      }
      if (next === undefined) continue;
      const fix = await deps.fix(next);
      if (fix === null) return end(deps.blocked() ?? "off");
      const { counts, failed } = await kept(deps, next, fix);
      done[counts] += 1;
      outcomes.push(fix.outcome);
      const answered = fix.outcome.kind !== "failed" || fix.outcome.reason !== "lookup";
      if (answered) await restFailures();
      if (failed.length > 0)
        failures.push({ path: next.song.path, problems: failed, at: deps.now() });
      // It rests as well: led by one song too large for the phone, every batch would end here.
      if (fix.outcome.kind === "failed" && fix.outcome.noRoom) {
        await restFailures();
        return end("storage");
      }
      if (lookupsUnreachable(outcomes)) {
        const stopped = deps.blocked();
        if (stopped !== null) return end(stopped);
        await restFailures();
        return end("unreachable");
      }
    }
    if (failures.length > 0) {
      const stopped = deps.blocked();
      if (stopped !== null) return end(stopped);
      await restFailures();
    }
    if (due.length > AUTO_FIX_SONGS) return end("full");
    if (deps.replace === null) return end("done");
    // Something may have come due since the batch was picked, and genres wait for it.
    const now = due.length === 0 ? songs : await deps.songs();
    if (autoFixesDue(now, deps.marks.get(), deps.now()).length > 0) return end("done");
    const outdated = genreReplacementsDue(now, deps.marks.get(), deps.now());
    const room = AUTO_FIX_SONGS - due.length;
    for (const picked of outdated.slice(0, room)) {
      await deps.turn();
      const read = await deps.songs([picked.id]);
      const [song] = genreReplacementsDue(read, deps.marks.get(), deps.now());
      const halt = halted();
      if (halt !== null) return end(halt);
      if (song === undefined) continue;
      const replaced = await deps.replace(song);
      done[replaced === "replaced" ? "replaced" : "failed"] += 1;
      if (replaced === "replaced") deps.filled(song);
      if (replaced === "noRoom") return end("storage");
    }
    return end(outdated.length > room ? "full" : "done");
  } catch (cause) {
    deps.broke(cause);
    return end("error");
  }
};

/** Keeps what [fix] did to a song, and says how the batch counts it and which problems failed. */
const kept = async <S extends AutoFixSong>(
  deps: AutoFixDeps<S>,
  { song, problems }: AutoFixDue<S>,
  { outcome, answered }: SongFix,
): Promise<{
  readonly counts: "filled" | "notFound" | "failed";
  readonly failed: readonly FixProblem[];
}> => {
  const autoFilled = filledProblems(outcome);
  const at = deps.now();
  // Found but not written: nothing of it was settled.
  const unwritten = outcome.kind === "failed" && outcome.reason === "write";
  const settled = unwritten ? [] : answered;
  const failed = problems.filter((problem) => !settled.includes(problem));
  const attempts = problems.flatMap((problem) => {
    if (settled.includes(problem)) return { problem, at, rules: FIX_SEARCH_RULES };
    // A year found while the number's service was down: kept as filled, and the rest is still due.
    if (autoFilled.includes(problem)) return { problem, at, rules: PLAIN_FIX_SEARCH_RULES };
    return [];
  });
  await deps.keep({ path: song.path, attempts, autoFilled });
  if (autoFilled.includes("place")) {
    const [now] = await deps.songs([song.id]);
    const marks = deps.marks.get();
    const carried = now === undefined ? marks : carryHealthMarks(marks, song, now);
    if (carried !== marks) deps.marks.set(carried);
  }
  if (autoFilled.length > 0) {
    deps.filled(song);
    return { counts: "filled", failed };
  }
  return {
    counts: outcome.kind === "failed" || failed.length > 0 ? "failed" : "notFound",
    failed,
  };
};
