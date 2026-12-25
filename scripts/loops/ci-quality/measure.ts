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
import { findBugs, inject } from "./bugs.ts";
import { makeCopies, type Copies } from "./copies.ts";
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

/** Runs [work] on each of [tasks], one at a time in each copy. */
const inCopies = async <T>(
  { dirs }: Copies,
  tasks: readonly T[],
  work: (task: T, copy: string) => Promise<void>,
): Promise<void> => {
  const queue = [...tasks];
  await Promise.all(
    dirs.map(async (copy) => {
      for (let task = queue.shift(); task !== undefined; task = queue.shift())
        await work(task, copy);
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
    const left = deadline - from;
    if (left <= 0) return;
    const allowed = Math.min(left, HUNG);
    const { result, failed } = await copies.run(copy, folderOf(area), group, allowed, true);
    // Out of time, not broken: nothing is known of these tests.
    if (result === "stopped" && left < HUNG) return;
    // A run that died without naming a test can't vouch for any of its tests.
    const bad = result === "passed" ? [] : failed.length > 0 ? failed : group;
    for (const test of group)
      if (bad.includes(test)) broken.add(test);
      else passed.set(test, Date.now() - from);
  });
  return { passed, broken };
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

const main = async (): Promise<object> => {
  const copies = await makeCopies(root, commit, values.inventory ? 1 : jobs, deadline + 60_000);
  try {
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
    let untried = 0;
    await inCopies(copies, picked, async ({ area, bug }, copy) => {
      const { direct = [], others = [] } = reached.get(bug.file) ?? {};
      const blocked = [...direct, ...others].find((test) => broken.has(test));
      if (blocked !== undefined) {
        leftOut.set(bug.file, `their tests fail in a copy without any bug: ${blocked}`);
        return;
      }
      if (![...direct, ...others].every((test) => passed.has(test))) {
        untried += 1;
        return;
      }
      const file = join(copy, bug.file);
      const source = readFileSync(file, "utf8");
      let caught = false;
      writeFileSync(file, inject(source, bug));
      try {
        for (const tests of runsOf(area, direct, others, passed)) {
          if (tests.length === 0) continue;
          const left = deadline - Date.now();
          const { result } =
            left > 0
              ? await copies.run(copy, folderOf(area), tests, Math.min(left, HUNG))
              : { result: "stopped" };
          if (result === "stopped" && left < HUNG) {
            untried += 1;
            return;
          }
          caught = result !== "passed";
          if (caught) break;
        }
      } finally {
        writeFileSync(file, source);
      }
      tried.push({ bug, area, caught, tests: direct.length + others.length });
    });

    const stale = known.equivalents.filter(
      (entry) => ![...core.bugs, ...scripts.bugs].some((bug) => isEquivalent(bug, entry)),
    );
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
      untried,
      leftOut,
      escaped,
      ...read,
      notes: [
        `The round took ${Math.round((Date.now() - started) / 6000) / 10} minutes`,
        `${known.equivalents.length - stale.length} known bugs that change nothing weren't tried`,
        ...stale.map(({ file, before }) => `known.json no longer matches: ${file}: ${before}`),
        ...read.notes,
      ],
    });
  } finally {
    await copies.remove();
  }
};

// Gentle on a PC that is in use; every process started from here inherits it.
if (values.gentle) setPriority(constants.priority.PRIORITY_BELOW_NORMAL);
const report = await main().catch((error: unknown) => ({ failed: (error as Error).message }));
// A late answer from GitHub may still be on its way, and nothing waits for it any more.
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`, () => process.exit());
