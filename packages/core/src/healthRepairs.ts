/**
 * Library Health's repairs as its rows show them: per problem, how many of the songs it sent to
 * Fix Songs were looked up, for how long, and how it ended. The run goes song by song, each for
 * all it lacks, so several rows advance at once.
 */
import type { Catalogue } from "./catalogueEn.ts";
import { ONLINE_PROBLEMS, type HealthProblem, type HealthRunEnd } from "./libraryHealth.ts";
import { formatDuration } from "./time.ts";

/** Songs by problem, by a key of their own (their file's path). */
export type RepairSongs = { readonly [P in HealthProblem]?: readonly string[] };

export interface HealthRepair {
  readonly total: number;
  readonly done: number;
  readonly startedAt: number;
  /** Null while its run goes on. */
  readonly endedAt: number | null;
  /** How many still lack it, once counted after the run; null until then. */
  readonly left: number | null;
  /** How many of those a service didn't answer for, or couldn't be written. */
  readonly failed: number;
  /** Its run ended by itself before it got to all of them. */
  readonly stopped: boolean;
}

export type HealthRepairs = { readonly [P in HealthProblem]?: HealthRepair };

interface Tracked {
  readonly songs: Set<string>;
  readonly waiting: Set<string>;
  readonly failed: Set<string>;
  repair: HealthRepair;
}

export const createHealthRepairs = (clock: () => number) => {
  const tracked = new Map<HealthProblem, Tracked>();
  /**
   * The problems the run going on is done with for each song, and whether it failed at them: it
   * reports none of them again.
   */
  const looked = new Map<string, Map<HealthProblem, boolean>>();
  const change = (it: Tracked, next: Partial<HealthRepair>): void => {
    it.repair = { ...it.repair, ...next };
  };
  const done = (problem: HealthProblem, it: Tracked, song: string): void => {
    const failed = looked.get(song)?.get(problem);
    if (failed === undefined || !it.waiting.delete(song)) return;
    if (failed) it.failed.add(song);
    change(it, { done: it.songs.size - it.waiting.size });
  };
  /**
   * Counts what is left of [it], without its songs left as they are ([aside]): nothing was written
   * in those. It is dropped with none but them, or when songs it never had lack the same.
   */
  const count = (
    problem: HealthProblem,
    it: Tracked,
    lacking: RepairSongs,
    aside: RepairSongs,
  ): void => {
    const left = lacking[problem] ?? [];
    const kept = new Set(it.songs);
    for (const song of aside[problem] ?? []) kept.delete(song);
    if (kept.size === 0 || left.some((song) => !it.songs.has(song))) {
      tracked.delete(problem);
      return;
    }
    let done = 0;
    for (const song of kept) if (!it.waiting.has(song)) done += 1;
    change(it, {
      total: kept.size,
      done,
      left: left.length,
      failed: left.filter((song) => it.failed.has(song)).length,
    });
  };
  return {
    now: (): HealthRepairs =>
      Object.fromEntries([...tracked].map(([problem, { repair }]) => [problem, repair])),
    /**
     * Songs sent to the run: they join a repair going on, and start an ended one over. Those the
     * run already looked up, for another row or a menu, are done, except for a genre: those
     * [replacing] theirs go to the run again for it.
     */
    send: (sent: RepairSongs, replacing: readonly string[] = []): void => {
      for (const song of replacing)
        if (tracked.get("genre")?.songs.has(song) !== true) looked.get(song)?.delete("genre");
      for (const [problem, songs] of Object.entries(sent) as [HealthProblem, readonly string[]][]) {
        let it = tracked.get(problem);
        if (it === undefined || it.repair.endedAt !== null) {
          const startedAt = clock();
          it = {
            songs: new Set(),
            waiting: new Set(),
            failed: new Set(),
            repair: {
              total: 0,
              done: 0,
              startedAt,
              endedAt: null,
              left: null,
              failed: 0,
              stopped: false,
            },
          };
          tracked.set(problem, it);
        }
        for (const song of songs) {
          if (it.songs.has(song)) continue;
          it.songs.add(song);
          it.waiting.add(song);
        }
        change(it, { total: it.songs.size });
        for (const song of songs) done(problem, it, song);
      }
    },
    /** The run is done with [song] for [problems], having failed at [lost] (`problemsLost`). */
    looked: (
      song: string,
      lost: readonly HealthProblem[],
      problems: readonly HealthProblem[] = ONLINE_PROBLEMS,
    ): void => {
      const known = looked.get(song) ?? new Map<HealthProblem, boolean>();
      for (const problem of problems) known.set(problem, lost.includes(problem));
      looked.set(song, known);
      for (const [problem, it] of tracked) if (it.repair.endedAt === null) done(problem, it, song);
    },
    /**
     * The run ended. The rows keep their count until `settle`; a cancelled one's go as before.
     * Returns the songs it failed at.
     */
    end: (end: HealthRunEnd): RepairSongs => {
      const endedAt = clock();
      const failed: { [P in HealthProblem]?: readonly string[] } = {};
      looked.clear();
      for (const [problem, it] of tracked) {
        if (it.repair.endedAt !== null) continue;
        if (it.failed.size > 0) failed[problem] = [...it.failed];
        if (end === "cancelled") tracked.delete(problem);
        else change(it, { endedAt, stopped: end !== "done" && it.waiting.size > 0 });
      }
      return failed;
    },
    /**
     * The Library was counted after the run: [lacking] are the songs each problem still has, and
     * [aside] those left as they are for it.
     */
    settle: (lacking: RepairSongs, aside: RepairSongs = {}): void => {
      for (const [problem, it] of tracked)
        if (it.repair.endedAt !== null && it.repair.left === null)
          count(problem, it, lacking, aside);
    },
    /** The counts changed since: the settled ones follow them. */
    recount: (lacking: RepairSongs, aside: RepairSongs = {}): void => {
      for (const [problem, it] of tracked)
        if (it.repair.left !== null) count(problem, it, lacking, aside);
    },
    /** Forgets those with nothing left, which only say so until the page is left. */
    forgetDone: (): void => {
      for (const [problem, { repair }] of tracked) if (repair.left === 0) tracked.delete(problem);
    },
  };
};

export interface RepairLabel {
  /** `left`: nothing was found for some, which is common. `failed`: something went wrong. */
  readonly kind: "queued" | "fixing" | "done" | "left" | "failed";
  readonly text: string;
  /** How much of the label is filled. */
  readonly fraction: number;
}

/**
 * What a row's label says of [repair] at [now], or null for no label. Without [now], a repair going
 * on leaves its time out (a screen reader's row, which would read a new one each second). [first]: the run is on this
 * row's songs, though none is done. [running]: the page's run goes on.
 */
export const healthRepairLabel = (
  repair: HealthRepair | undefined,
  {
    now,
    first,
    running,
  }: { readonly now: number | null; readonly first: boolean; readonly running: boolean },
  { repair: say, sources }: Catalogue["libraryHealth"],
): RepairLabel | null => {
  if (repair === undefined || repair.total === 0) return null;
  const { total, done, startedAt, endedAt, left, failed, stopped } = repair;
  if (endedAt === null && !running) return null;
  const until = endedAt ?? now;
  const time = until === null ? null : formatDuration(Math.max(0, until - startedAt));
  const fraction = done / total;
  if (left === null)
    return done === 0 && !first
      ? { kind: "queued", text: sources.queued, fraction: 0 }
      : { kind: "fixing", text: say.fixing(done, total, time), fraction };
  // The run ended before this problem's turn: its row offers Fix again.
  if (stopped && done === 0) return null;
  if (left === 0) return { kind: "done", text: say.done(total, time), fraction: 1 };
  if (stopped) return { kind: "failed", text: say.stopped(done, total), fraction };
  if (failed > 0)
    return { kind: "failed", text: say.failed(total - left, total, failed), fraction: 1 };
  return { kind: "left", text: say.notFound(total - left, total, left), fraction: 1 };
};
