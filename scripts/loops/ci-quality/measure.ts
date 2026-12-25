/**
 * The CI quality loop's measurement: puts small bugs in Core and the scripts, one at a time in a
 * disposable copy, and counts those the tests catch. Prints the report as JSON.
 *   node scripts/loops/ci-quality/measure.ts [--seed <text>] [--core 180] [--scripts 180]
 *                                            [--minutes 40] [--jobs 6]
 *   node scripts/loops/ci-quality/measure.ts --inventory   the definition's inventory, from today's
 *                                                          code and history
 * The same commit, seed and numbers of bugs give the same result unless the time runs out. The
 * seed is the date by default. It gives way to other programs, except with --no-gentle. known.json holds the bugs no test could catch and the tests that
 * can't run in a copy.
 */
import { execFile, execFileSync } from "node:child_process";
import { globSync, readFileSync, writeFileSync } from "node:fs";
import { constants, setPriority } from "node:os";
import { join, matchesGlob, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { parseArgs, promisify } from "node:util";
import { parseTestCommand } from "../../ci/run-tests.ts";
import { findBugs, inject, type Bug } from "./bugs.ts";
import { GIT_ENVIRONMENT, makeCopies, type Copies } from "./copies.ts";
import {
  ciMinutes,
  escapedByArea,
  failedTests,
  falseFailures,
  suspects,
  type Job,
  type Run,
} from "./history.ts";
import { buildReport, inventoryOf, type Injected, type Tried } from "./report.ts";
import { isEquivalent, sampleBugs, testsReaching, type Equivalent } from "./sample.ts";

const { values } = parseArgs({
  allowNegative: true,
  options: {
    seed: { type: "string", default: new Date().toISOString().slice(0, 10) },
    core: { type: "string", default: "180" },
    scripts: { type: "string", default: "180" },
    minutes: { type: "string", default: "40" },
    jobs: { type: "string", default: "6" },
    inventory: { type: "boolean", default: false },
    gentle: { type: "boolean", default: true },
    // For its test: another repository, with its own known.json.
    root: { type: "string", default: resolve(import.meta.dirname, "..", "..", "..") },
    known: { type: "string", default: join(import.meta.dirname, "known.json") },
  },
});
const { root, seed } = values;
const started = Date.now();
/** When the last bug stops: the rest of the limit is for deleting the copies. */
const deadline = started + Number(values.minutes) * 0.85 * 60_000;
const jobs = Number(values.jobs);

const known = JSON.parse(readFileSync(values.known, "utf8")) as {
  readonly equivalents: readonly Equivalent[];
  /** Tests that can't run in a copy, so the files they reach get no bug. */
  readonly tests: readonly { readonly file: string; readonly why: string }[];
};

const MAX_OUTPUT = 256 * 1024 * 1024;
const git = (...args: string[]): string =>
  execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: MAX_OUTPUT,
    env: GIT_ENVIRONMENT,
  });
const lines = (text: string): string[] => text.split(/\r?\n/).filter((line) => line !== "");

const commit = git("rev-parse", "HEAD").trim();

const CORE = "packages/core/src/";
/** What only tests use, declarations, and this loop, which can't judge itself. */
const NOT_CODE =
  /\.d\.[cm]?ts$|(?:^|\/)(?:test[-.]|testing|fake)[^/]*$|\/fixtures\/|^scripts\/loops\/ci-quality\//;

/** An area's files in a copy, its tests as CI picks them, and every bug that could go in. */
const readArea = (copy: string, area: Injected) => {
  const core = area === "core";
  const files = new Map(
    globSync(core ? `${CORE}**/*.ts` : "scripts/**/*.{ts,mts,js,mjs,cjs,sh}", { cwd: copy })
      .map((file) => file.replaceAll("\\", "/"))
      .toSorted()
      .map((file) => [file, readFileSync(join(copy, file), "utf8")]),
  );
  const manifest = JSON.parse(readFileSync(join(copy, "package.json"), "utf8")) as {
    readonly scripts: Readonly<Record<string, string>>;
  };
  const patterns = core
    ? [`${CORE}**/*.test.ts`]
    : parseTestCommand(manifest.scripts["test:scripts"] ?? "").patterns;
  const tests = new Set(
    [...files.keys()].filter((file) => patterns.some((pattern) => matchesGlob(file, pattern))),
  );
  const bugs = [...files]
    .filter(([file]) => !/\.test\.|\.sh$/.test(file) && !NOT_CODE.test(file))
    .flatMap(([file, source]) => findBugs(file, source));
  return { area, tests, bugs, reaching: testsReaching(files, tests, `${CORE}index.ts`) };
};

/** Runs [work] on each of [tasks], one at a time in each copy, until it says false for the copy. */
const inCopies = async <T>(
  { dirs }: Copies,
  tasks: readonly T[],
  work: (task: T, copy: string) => Promise<boolean>,
): Promise<void> => {
  const queue = [...tasks];
  await Promise.all(
    dirs.map(async (copy) => {
      for (let task = queue.shift(); task !== undefined; task = queue.shift())
        if (!(await work(task, copy))) return;
    }),
  );
};

const inGroups = <T>(all: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(all.length / size) }, (_, i) =>
    all.slice(i * size, (i + 1) * size),
  );

/**
 * The runs of tests that try a bug, those most likely to catch it cheaply first: the rest needn't
 * run then. Core's tests share one process, as in its own test script; a script's test has its own.
 */
const runsOf = (
  area: Injected,
  direct: readonly string[],
  others: readonly string[],
  time: ReadonlyMap<string, number>,
): (readonly string[])[] =>
  area === "core"
    ? [direct, others]
    : [...direct, ...others]
        .toSorted((a, b) => (time.get(a) ?? 0) - (time.get(b) ?? 0))
        .map((test) => [test]);
const folderOf = (area: Injected): string => (area === "core" ? "packages/core" : ".");

/** Longer than any run of tests takes, even on a busy PC: one that hangs without using the CPU. */
const HUNG = 5 * 60_000;

/** Runs [tests] in [copy], or gives null when the round's time ran out first. */
const runInTime = async (
  copies: Copies,
  copy: string,
  area: Injected,
  tests: readonly string[],
  toTheEnd = false,
) => {
  const left = deadline - Date.now();
  if (left <= 0) return null;
  const ran = await copies.run(copy, folderOf(area), tests, Math.min(left, HUNG), toTheEnd);
  return ran.result === "stopped" && left < HUNG ? null : ran;
};

/** Runs the tests without a bug: how long each that passes takes, and those that fail even so. */
const baseline = async (copies: Copies, tests: Readonly<Record<Injected, readonly string[]>>) => {
  const passed = new Map<string, number>();
  const broken = new Set<string>();
  const groups = [
    ...inGroups(tests.core, 100).map((group) => ["core", group] as const),
    ...tests.scripts.map((test) => ["scripts", [test]] as const),
  ];
  await inCopies(copies, groups, async ([area, group], copy) => {
    const from = Date.now();
    const ran = await runInTime(copies, copy, area, group, true);
    // Out of time, not broken: nothing is known of these tests.
    if (ran === null) return true;
    const { result, failed } = ran;
    // A run that died without naming a test can't vouch for any of its tests.
    const bad = result === "passed" ? [] : failed.length > 0 ? failed : group;
    for (const test of group)
      if (bad.includes(test)) broken.add(test);
      else passed.set(test, Date.now() - from);
    return true;
  });
  return { passed, broken };
};

type Verdict =
  | { readonly is: "caught" | "missed" | "out of time" | "copy broken" }
  /** Its test failed without the bug too, so it says nothing about the bug. */
  | { readonly is: "uncounted"; readonly test: string };

/** Tries bugs, each in a copy put back as the commit has it. */
const makeTrial = (copies: Copies) => {
  /** Whether each test that failed with a bug passes without one: run once, for all its bugs. */
  const clean = new Map<string, ReturnType<typeof runInTime>>();
  return async (
    copy: string,
    area: Injected,
    bug: Bug,
    runs: readonly (readonly string[])[],
  ): Promise<Verdict> => {
    if (runs.length === 0) return { is: "missed" };
    if (Date.now() >= deadline) return { is: "out of time" };
    if (!(await copies.restore(copy))) return { is: "copy broken" };
    const file = join(copy, bug.file);
    writeFileSync(file, inject(readFileSync(file, "utf8"), bug));
    for (const tests of runs) {
      const ran = await runInTime(copies, copy, area, tests);
      if (ran === null) return { is: "out of time" };
      if (ran.result === "passed") continue;
      // A run that died without naming a test: any of them.
      const failed = ran.failed.length > 0 ? ran.failed.slice(0, 1) : tests;
      if (failed.some((test) => !clean.has(test)) && !(await copies.restore(copy)))
        return { is: "copy broken" };
      const unknown = failed.filter((test) => !clean.has(test));
      if (unknown.length > 0) {
        const again = runInTime(copies, copy, area, unknown);
        for (const test of unknown) clean.set(test, again);
      }
      const results = await Promise.all(failed.map((test) => clean.get(test)));
      if (results.includes(null)) return { is: "out of time" };
      if (results.every((one) => one?.result === "passed")) return { is: "caught" };
      const test = failed.length === 1 ? failed[0]! : `one of ${failed.length} test files`;
      return { is: "uncounted", test };
    }
    return { is: "missed" };
  };
};

const REPO = "repos/LeoPerez8/wave";
const DAYS_OF_RUNS = 7;
/** At most this many commits are looked into: each costs an API call per run. */
const MAX_SUSPECTS = 40;

/** The jobs that failed and then passed on the same commit lately, and how long CI takes. */
const readActions = async () => {
  const gh = async (...args: string[]): Promise<string> =>
    (
      await promisify(execFile)("gh", ["api", ...args], {
        windowsHide: true,
        maxBuffer: MAX_OUTPUT,
        timeout: 60_000,
      })
    ).stdout;
  const json = <T>(text: string): T[] => lines(text).map((line) => JSON.parse(line) as T);
  const since = new Date(started - DAYS_OF_RUNS * 86_400_000).toISOString().slice(0, 10);
  const runs = json<Run>(
    await gh(
      "--paginate",
      `${REPO}/actions/runs?per_page=100&status=completed&created=%3E%3D${since}`,
      "--jq",
      ".workflow_runs[] | {id, name, head_sha, event, run_attempt, conclusion, run_started_at, updated_at}",
    ),
  );
  const groups = suspects(runs);
  const names: string[] = [];
  const jobsOf = async (run: Run): Promise<Job[]> =>
    json(
      await gh(
        "--paginate",
        `${REPO}/actions/runs/${run.id}/jobs?filter=all&per_page=100`,
        "--jq",
        ".jobs[] | {id, name, run_attempt, conclusion, steps: [.steps[] | {name, conclusion}]}",
      ),
    );
  let read = 0;
  for (const group of groups.slice(0, MAX_SUSPECTS)) {
    if (Date.now() > deadline) break;
    try {
      const jobs = [];
      for (const run of group) jobs.push({ run, jobs: await jobsOf(run) });
      for (const { job, name } of falseFailures(jobs)) {
        const tests = /test/i.test(name)
          ? failedTests(
              await gh(`${REPO}/actions/jobs/${job.id}/logs`, "--allow-escape-sequences").catch(
                () => "",
              ),
            )
          : [];
        names.push(tests.length > 0 ? `${name}: ${tests.join(", ")}` : name);
      }
      read += 1;
    } catch {
      // One answer that didn't come leaves its commit unread, and the report says how many.
    }
  }
  return {
    falseFailures: { names, unread: groups.length - read },
    ciMinutes: ciMinutes(runs),
    notes: [`False failures: CI runs since ${since}`],
  };
};

/** The files each merged fix/ PR changed. */
const readFixes = (): string[][] =>
  git(
    "log",
    "--first-parent",
    "--diff-merges=first-parent",
    "--name-only",
    "--no-renames",
    "--extended-regexp",
    "--grep=^Merge pull request #[0-9]+ from [^/]+/fix/",
    "--format=%x00",
    commit,
  )
    .split("\0")
    .slice(1)
    .map(lines);

const measureIn = async (copies: Copies) => {
  const escaped = escapedByArea(readFixes());
  const [first = ""] = copies.dirs;
  const core = readArea(first, "core");
  const scripts = readArea(first, "scripts");
  const possible = { core: core.bugs, scripts: scripts.bugs };
  if (values.inventory)
    return inventoryOf({ possible, escaped }).map((item) => ({ ...item, justified: null }));

  const actions = readActions().catch((error: unknown) => ({
    falseFailures: null,
    ciMinutes: null,
    notes: [`GitHub Actions couldn't be read: ${lines((error as Error).message)[0]}`],
  }));

  // A test that can't run here might have caught the bug, so a file it reaches is left out.
  const cantRun = new Map(known.tests.map(({ file, why }) => [file, why]));
  const leftOut = new Map<string, string>();
  const reached = new Map<string, { readonly direct: string[]; readonly others: string[] }>();
  for (const { bugs, reaching } of [core, scripts])
    for (const file of new Set(bugs.map((bug) => bug.file))) {
      const tests = reaching(file);
      reached.set(file, tests);
      const blocked = [...tests.direct, ...tests.others].find((test) => cantRun.has(test));
      if (blocked !== undefined) leftOut.set(file, `their tests ${cantRun.get(blocked)}`);
    }
  const sampled = [core, scripts].flatMap(({ area, bugs }) => {
    const open = bugs.filter(
      (bug) =>
        !leftOut.has(bug.file) && !known.equivalents.some((entry) => isEquivalent(bug, entry)),
    );
    return sampleBugs(open, Number(values[area]), seed).map((bug, index, all) => ({
      area,
      bug,
      // Both areas advance together, so a round cut short is short of both.
      order: index / all.length,
    }));
  });
  const picked = sampled.toSorted((a, b) => a.order - b.order);
  const testsOf = (area: Injected): string[] => [
    ...new Set(
      picked
        .filter((one) => one.area === area)
        .flatMap(({ bug }) => {
          const tests = reached.get(bug.file);
          return [...(tests?.direct ?? []), ...(tests?.others ?? [])];
        }),
    ),
  ];
  const { passed, broken } = await baseline(copies, {
    core: testsOf("core"),
    scripts: testsOf("scripts"),
  });

  const tried: Tried[] = [];
  const uncounted: string[] = [];
  let blockedBugs = 0;
  let brokenCopies = 0;
  const trial = makeTrial(copies);
  await inCopies(copies, picked, async ({ area, bug }, copy) => {
    const { direct = [], others = [] } = reached.get(bug.file) ?? {};
    const tests = [...direct, ...others];
    const blocked = tests.find((test) => broken.has(test));
    if (blocked !== undefined) {
      leftOut.set(bug.file, `their tests fail in a copy without any bug: ${blocked}`);
      blockedBugs += 1;
      return true;
    }
    if (!tests.every((test) => passed.has(test))) return true;
    const runs = runsOf(area, direct, others, passed).filter((run) => run.length > 0);
    const verdict = await trial(copy, area, bug, runs);
    if (verdict.is === "uncounted") uncounted.push(verdict.test);
    else if (verdict.is === "caught" || verdict.is === "missed")
      tried.push({ bug, area, caught: verdict.is === "caught", tests: tests.length });
    else if (verdict.is === "copy broken") {
      brokenCopies += 1;
      return false;
    }
    return true;
  });

  const equivalents = known.equivalents.map((entry) => ({
    where: `${entry.file}: ${entry.before}`,
    matches: [...core.bugs, ...scripts.bugs].filter((bug) => isEquivalent(bug, entry)).length,
  }));
  const late = {
    falseFailures: null,
    ciMinutes: null,
    notes: ["No time to read GitHub Actions"],
  };
  const read = await Promise.race([
    actions,
    setTimeout(Math.max(5000, deadline - Date.now()), late, { ref: false }),
  ]);
  return buildReport({
    commit,
    seed,
    now: new Date().toISOString(),
    possible,
    tried,
    untried: picked.length - tried.length - uncounted.length - blockedBugs,
    uncounted,
    leftOut,
    escaped,
    ...read,
    notes: [
      `The round took ${Math.round((Date.now() - started) / 6000) / 10} minutes`,
      `${equivalents.reduce((sum, { matches }) => sum + matches, 0)} known bugs that change nothing weren't tried`,
      ...equivalents.flatMap(({ where, matches }) => {
        if (matches === 1) return [];
        // Only one of them was shown to change nothing.
        const said = matches === 0 ? "no longer matches" : `matches ${matches} bugs`;
        return [`known.json ${said}: ${where}`];
      }),
      ...(brokenCopies > 0
        ? [`${brokenCopies} copies couldn't be put back after a bug and were left unused`]
        : []),
      ...read.notes,
    ],
  });
};

const main = async (): Promise<object> => {
  const copies = await makeCopies(root, commit, values.inventory ? 1 : jobs, deadline + 60_000);
  const report = await measureIn(copies).catch((error: unknown) => ({
    failed: (error as Error).message,
    notes: [],
  }));
  const left = await copies.remove();
  if (left === null) return report;
  if (!Array.isArray(report)) return { ...report, notes: [...report.notes, left] };
  console.error(left);
  return report;
};

// Gentle on a PC that is in use; every process started from here inherits it.
if (values.gentle) setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
const report = await main().catch((error: unknown) => ({ failed: (error as Error).message }));
// A late answer from GitHub may still be on its way, and nothing waits for it any more.
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`, () => process.exit());
