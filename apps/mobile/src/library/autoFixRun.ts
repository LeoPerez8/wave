import {
  AUTO_FIX_MS,
  AUTO_FIX_SONGS,
  FIX_SEARCH_RULES,
  PLAIN_FIX_SEARCH_RULES,
  autoFixesDue,
  carryHealthMarks,
  filledProblems,
  lookupsUnreachable,
  type AutoFixBatch,
  type AutoFixBlock,
  type AutoFixDue,
  type AutoFixEnd,
  type AutoFixSong,
  type FixProblem,
  type SongTagOutcome,
} from "@wave/core";
import type { LookedUp } from "@wave/client/db/fixAttempts";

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
  readonly keep: (lookedUp: LookedUp) => Promise<void>;
  /** Hears each song it filled something in. */
  readonly filled: (song: S) => void;
  /** The next free turn of the phone's background work. */
  readonly turn: () => Promise<void>;
  readonly now: () => number;
  /** Hears what broke when the batch ends with an error. */
  readonly broke: (cause: unknown) => void;
}

/**
 * One batch of what Wave fixes on its own (docs/spec/automatic-fixes.md): the songs missing
 * something that is due, most played first, one after another. Each is read again just before its
 * turn, so one edited, left as is or gone since the batch was picked is seen as it is now, and
 * what it did is kept song by song, so a batch cut short loses nothing. It never throws.
 */
export const runAutoFix = async <S extends AutoFixSong>(
  deps: AutoFixDeps<S>,
): Promise<AutoFixBatch> => {
  const done = { filled: 0, notFound: 0, failed: 0 };
  const end = (ended: AutoFixEnd): AutoFixBatch => ({ ...done, ended });
  try {
    const startedAt = deps.now();
    const blocked = deps.blocked();
    if (blocked !== null) return end(blocked);
    const due = autoFixesDue(await deps.songs(), deps.marks.get(), startedAt);
    const outcomes: SongTagOutcome[] = [];
    for (const { song: picked } of due.slice(0, AUTO_FIX_SONGS)) {
      await deps.turn();
      const [next] = autoFixesDue(await deps.songs([picked.id]), deps.marks.get(), deps.now());
      const block = deps.blocked();
      if (block !== null) return end(block);
      if (deps.now() - startedAt >= AUTO_FIX_MS) return end("time");
      if (next === undefined) continue;
      const fix = await deps.fix(next);
      if (fix === null) return end(deps.blocked() ?? "off");
      done[await kept(deps, next, fix)] += 1;
      outcomes.push(fix.outcome);
      if (fix.outcome.kind === "failed" && fix.outcome.noRoom) return end("storage");
      if (lookupsUnreachable(outcomes)) return end("unreachable");
    }
    return end(due.length > AUTO_FIX_SONGS ? "full" : "done");
  } catch (cause) {
    deps.broke(cause);
    return end("error");
  }
};

/** Keeps what [fix] did to a song, and says how the batch counts it. */
const kept = async <S extends AutoFixSong>(
  deps: AutoFixDeps<S>,
  { song, problems }: AutoFixDue<S>,
  { outcome, answered }: SongFix,
): Promise<"filled" | "notFound" | "failed"> => {
  const autoFilled = filledProblems(outcome);
  const at = deps.now();
  const attempts = problems.flatMap((problem) => {
    if (answered.includes(problem)) return { problem, at, rules: FIX_SEARCH_RULES };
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
    return "filled";
  }
  return outcome.kind === "failed" || problems.some((it) => !answered.includes(it))
    ? "failed"
    : "notFound";
};
