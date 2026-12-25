// Whether the tests catch a bug, in a copy put back as the commit has it. memory.ts keeps the
// answers, and a change to this file drops them all.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { inject, type Bug } from "./bugs.ts";
import type { Copies, Ran } from "./copies.ts";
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

const named = (tests: readonly string[]): string =>
  tests.length === 1 ? tests[0]! : `one of ${tests.length} test files`;

/**
 * Judges bugs until [deadline]. A bug is caught only if its test fails with it, passes without it
 * and fails with it again, so a test that a busy PC made fail doesn't count.
 */
export const makeJudge = (
  copies: Copies,
  deadline: number,
  /** The CPU seconds each slow test may use. They run last. */
  slow: ReadonlyMap<string, number> = new Map(),
) => {
  /** Runs [tests] in [copy], or gives null when the round's time ran out first. */
  const run = async (
    copy: string,
    { dir }: Suite,
    tests: readonly string[],
  ): Promise<Ran | null> => {
    const left = deadline - Date.now();
    if (left <= 0) return null;
    const ran = await copies.run(copy, dir, tests, {
      timeout: Math.min(left, HUNG),
      cpuSeconds: Math.max(...tests.map((test) => slow.get(test) ?? 0)),
    });
    return ran.result === "stopped" && left < HUNG ? null : ran;
  };
  /** Whether each test that failed with a bug passes without one: asked once, for all its bugs. */
  const clean = new Map<string, Promise<Ran | null>>();

  return async (
    copy: string,
    suite: Suite,
    bug: Bug,
    direct: readonly string[],
    others: readonly string[],
  ): Promise<Verdict> => {
    const putIn = async (): Promise<boolean> => {
      if (!(await copies.restore(copy))) return false;
      const file = join(copy, bug.file);
      writeFileSync(file, inject(readFileSync(file, "utf8"), bug));
      return true;
    };
    const runs = runsOf(suite, direct, others, slow);
    // Also for a file without tests: judged late, those would crowd out the ones with tests.
    if (Date.now() >= deadline) return { is: "out of time" };
    if (runs.length === 0) return { is: "missed" };
    if (!(await putIn())) return { is: "copy broken" };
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
      if (without.result !== "passed")
        return { is: "uncounted", why: `${named(by)} then failed without the bug too` };
      if (!(await putIn())) return { is: "copy broken" };
      const again = await run(copy, suite, by);
      if (again === null) return { is: "out of time" };
      if (again.result === "failed") return { is: "caught", by };
      return { is: "uncounted", why: `${named(by)} failed with the bug only once` };
    }
    return { is: "missed" };
  };
};
