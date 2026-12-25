// Whether the tests catch a bug, in a copy put back as the commit has it. memory.ts keeps the
// answers, and a change to this file drops them all.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inject, type Bug } from "./bugs.ts";
import type { Copies, Ran } from "./copies.ts";
import { couldNotice, readTrace, type Trace } from "./coverage.ts";
import type { Suite } from "./repo.ts";

export type Verdict =
  /** By these test files, or by one of them when the run died without naming any. */
  | { readonly is: "caught"; readonly by: readonly string[] }
  | { readonly is: "missed" | "out of time" | "copy broken" }
  /** Nobody can tell: the reason says what happened to which test. */
  | { readonly is: "uncounted"; readonly why: string };

/** Longer than any run of tests takes, even on a busy PC: one that hangs without using the CPU. */
const HUNG = 5 * 60_000;

/**
 * The runs of tests that try a bug, those most likely to catch it first: the rest needn't run then.
 * Tests that share a process, as Core's do, share a run.
 */
const runsOf = (
  { oneProcess }: Suite,
  direct: readonly string[],
  others: readonly string[],
  slow: ReadonlyMap<string, number>,
) =>
  (oneProcess
    ? [direct, others]
    : [...direct, ...others]
        .toSorted((a, b) => Number(slow.has(a)) - Number(slow.has(b)))
        .map((test) => [test])
  ).filter((run) => run.length > 0);

/** Fewer tests than this are run with the bug at once: learning what each runs costs as much. */
const WORTH_TRACING = 4;
/** What a program a test starts executes can't be followed, unless it says so itself. */
const STARTS_PROGRAMS = /\b(?:spawn|exec|execFile|fork)(?:Sync)?\s*\(/;

const named = (tests: readonly string[]): string =>
  tests.length === 1 ? tests[0]! : `one of ${tests.length} test files`;

/**
 * Judges bugs until [deadline]. A bug is caught only if its test fails with it, passes without it
 * and fails with it again, so a test that a busy PC made fail doesn't count.
 */
export const makeJudge = (
  copies: Copies,
  deadline: number,
  {
    slow = new Map(),
    bugs = new Map(),
  }: {
    /** The CPU seconds each slow test may use. They run last. */
    readonly slow?: ReadonlyMap<string, number>;
    /** Every bug that will be judged, by file, so what a test runs is read once for all. */
    readonly bugs?: ReadonlyMap<string, readonly Bug[]>;
  } = {},
) => {
  /** Runs [tests] in [copy], or gives null when the round's time ran out first. */
  const run = async (
    copy: string,
    { dir }: Suite,
    tests: readonly string[],
    trace = false,
  ): Promise<Ran | null> => {
    const left = deadline - Date.now();
    if (left <= 0) return null;
    const ran = await copies.run(copy, dir, tests, {
      timeout: Math.min(left, HUNG),
      cpuSeconds: Math.max(...tests.map((test) => slow.get(test) ?? 0)),
      trace,
    });
    return ran.result === "stopped" && left < HUNG ? null : ran;
  };
  /** Whether each test that failed with a bug passes without one: asked once, for all its bugs. */
  const clean = new Map<string, Promise<Pick<Ran, "result"> | null>>();
  const traces = new Map<string, Promise<Trace | null>>();

  /** Runs [test] without a bug, for what it executes. That it passes answers `clean` too. */
  const traced = async (copy: string, suite: Suite, test: string): Promise<Trace | null> => {
    const ran = await run(copy, suite, [test], true);
    // It may only have been stopped by a busy PC, so it is asked again if it matters.
    if (ran?.result !== "passed") return null;
    if (!clean.has(test)) clean.set(test, Promise.resolve({ result: "passed" }));
    if (STARTS_PROGRAMS.test(suite.files.get(test) ?? "")) return null;
    return readTrace(ran.trace, bugs, (file) => suite.files.get(file)?.length);
  };
  /** Those of [tests] that could notice [bug], or null when the copy can't be used. */
  const noticing = async (
    copy: string,
    suite: Suite,
    bug: Bug,
    direct: readonly string[],
    others: readonly string[],
  ): Promise<readonly (readonly string[])[] | null> => {
    const tests = [...direct, ...others];
    if (tests.length < WORTH_TRACING) return [direct, others];
    if (tests.some((test) => !traces.has(test)) && !(await copies.restore(copy))) return null;
    // Another copy may take some of them meanwhile.
    for (const test of tests)
      if (!traces.has(test)) {
        const trace = traced(copy, suite, test);
        traces.set(test, trace);
        await trace;
      }
    const known = new Map(
      await Promise.all(tests.map(async (test) => [test, await traces.get(test)!] as const)),
    );
    return [direct, others].map((some) =>
      some.filter((test) => couldNotice(known.get(test) ?? null, bug, some === direct)),
    );
  };

  return async (
    copy: string,
    suite: Suite,
    bug: Bug,
    reachedBy: { readonly direct: readonly string[]; readonly others: readonly string[] },
  ): Promise<Verdict> => {
    const putIn = async (): Promise<boolean> => {
      if (!(await copies.restore(copy))) return false;
      const file = join(copy, bug.file);
      writeFileSync(file, inject(readFileSync(file, "utf8"), bug));
      return true;
    };
    const some = await noticing(copy, suite, bug, reachedBy.direct, reachedBy.others);
    if (some === null) return { is: "copy broken" };
    const [direct = [], others = []] = some;
    const runs = runsOf(suite, direct, others, slow);
    // Also for a file without tests: judged late, those would crowd out the ones with tests.
    if (Date.now() >= deadline) return { is: "out of time" };
    if (runs.length === 0) return { is: "missed" };
    if (!(await putIn())) return { is: "copy broken" };
    let doubt: string | null = null;
    for (const tests of runs) {
      const first = await run(copy, suite, tests);
      if (first === null) return { is: "out of time" };
      if (first.result === "passed") continue;
      if (first.result === "stopped")
        return { is: "uncounted", why: `${named(tests)} never ended` };
      const by = first.failed.length > 0 ? first.failed.slice(0, 1) : tests;
      const key = by.join("\0");
      if (!clean.has(key)) {
        if (!(await copies.restore(copy))) return { is: "copy broken" };
        // Asked again meanwhile by another copy: one answer is enough.
        if (!clean.has(key)) clean.set(key, run(copy, suite, by));
      }
      const without = await clean.get(key);
      if (without === null || without === undefined) return { is: "out of time" };
      const passes = without.result === "passed";
      if (!(await putIn())) return { is: "copy broken" };
      if (passes) {
        const again = await run(copy, suite, by);
        if (again === null) return { is: "out of time" };
        if (again.result === "failed") return { is: "caught", by };
        if (!(await putIn())) return { is: "copy broken" };
      }
      // Another test may still catch it.
      doubt ??= `${named(by)} ${passes ? "failed with the bug only once" : "then failed without the bug too"}`;
    }
    return doubt === null ? { is: "missed" } : { is: "uncounted", why: doubt };
  };
};
