/**
 * The CI quality loop's measurement: puts small bugs in every package whose tests run in Node, one
 * at a time in a disposable copy, and counts those the tests catch. Prints the report as JSON.
 *   node scripts/loops/ci-quality/measure.ts [--seed <text>] [--files <n>] [--minutes 40] [--jobs 6]
 *   node scripts/loops/ci-quality/measure.ts --inventory   the definition's inventory, from today's
 *                                                          code and history
 * Each file's result is kept in ~/.wave/loops/ci-quality/results.jsonl (memory.ts), so a round
 * spends its time on files that changed or were never reached. The same commit, seed and kept
 * results give the same report unless the time runs out; --files stops it after that many new
 * files. The seed is the date by default. It gives way to other programs, except with --no-gentle.
 * known.json holds the bugs no test could catch and the tests that can't run in a copy.
 */
import { execFile, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { constants, homedir, setPriority } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout } from "node:timers/promises";
import { parseArgs, promisify } from "node:util";
import { parseDefinition } from "../format.ts";
import { findBugs, type Bug, type Kind } from "./bugs.ts";
import { GIT_ENVIRONMENT, makeCopies, type Copies } from "./copies.ts";
import {
  areaOf,
  ciMinutes,
  escapedBy,
  failedTests,
  falseFailures,
  placeOf,
  suspects,
  whyOutOfReach,
  type Job,
  type Run,
} from "./history.ts";
import { makeJudge, type Verdict } from "./judge.ts";
import { hashOf, keep, makerOf, readKept, stillKnown, type Kept, type Tried } from "./memory.ts";
import { readSuites, type Suite } from "./repo.ts";
import { buildReport, inventoryOf, itemsOf, type FileResult } from "./report.ts";
import { isEquivalent, pickBugs, shuffled, type Equivalent } from "./sample.ts";

const { values } = parseArgs({
  allowNegative: true,
  options: {
    seed: { type: "string", default: new Date().toISOString().slice(0, 10) },
    files: { type: "string", default: "Infinity" },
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
  /** Tests that take longer than others: they run last, and may use this much CPU time. */
  readonly slow: readonly { readonly file: string; readonly cpuSeconds: number }[];
  /**
   * Tests that read the app's text and never run it, so they have no say on a bug. Only the tool
   * each checks depends on them, and it gets no bug.
   */
  readonly audits: readonly { readonly file: string; readonly checks: string }[];
};

const MAX_OUTPUT = 256 * 1024 * 1024;
const definition = parseDefinition(
  JSON.parse(readFileSync(join(import.meta.dirname, "definition.json"), "utf8")),
);
const DAY = 86_400_000;
const memory = join(
  process.env["WAVE_LOOPS_DIR"] ?? join(homedir(), ".wave", "loops"),
  definition.name,
  "results.jsonl",
);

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
  const since = new Date(started - DAYS_OF_RUNS * DAY).toISOString().slice(0, 10);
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

/** The files each merged fix/ or fast/fix/ PR changed. */
const readFixes = (): string[][] =>
  git(
    "log",
    "--first-parent",
    "--diff-merges=first-parent",
    "--name-only",
    "--no-renames",
    "--extended-regexp",
    "--grep=^Merge pull request #[0-9]+ from [^/]+/(fast/)?fix/",
    "--format=%x00",
    commit,
  )
    .split("\0")
    .slice(1)
    .map(lines);

/** A file a bug could go in, and what an earlier round still says of it. */
type Source = {
  readonly file: string;
  readonly suite: Suite;
  readonly place: string;
  readonly fixes: number;
  readonly bugs: readonly Bug[];
  readonly direct: readonly string[];
  readonly others: readonly string[];
  /** The hash of each test that reaches it. */
  readonly tests: ReadonlyMap<string, string>;
  readonly source: string;
  readonly kept: Kept | null;
};

/** Every file the loop could put a bug in, with the place it stands for. */
const readSources = (copy: string, kept: ReadonlyMap<string, Kept>) => {
  const suites = readSuites(copy, new Set(known.audits.map(({ file }) => file)));
  const fixes = readFixes();
  const fixesOf = escapedBy(fixes, (path) => path);
  const audited = new Set(known.audits.map(({ checks }) => checks));
  const cantRun = new Set(known.tests.map(({ file }) => file));
  const reached = new Map(
    suites.flatMap((suite) =>
      suite.code
        .filter((file) => areaOf(file) !== null)
        .map((file) => [file, { suite, ...suite.reaching(file) }]),
    ),
  );
  const testsOf = (path: string): string[] => {
    const { direct = [], others = [] } = reached.get(path) ?? {};
    return [...direct, ...others];
  };
  const place = (path: string) =>
    placeOf(path, {
      tested: (one) => testsOf(one).length > 0,
      blocked: (one) => audited.has(one) || testsOf(one).some((test) => cantRun.has(test)),
    });
  const hashes = new Map<string, string>();
  const hashOfTest = (suite: Suite, test: string): string => {
    const hash = hashes.get(test) ?? hashOf(test, suite.files.get(test) ?? "");
    hashes.set(test, hash);
    return hash;
  };
  const sources = [...reached].flatMap(([file, { suite, direct, others }]): Source[] => {
    const at = place(file);
    if (at === null || whyOutOfReach(at) !== null) return [];
    const text = suite.files.get(file) ?? "";
    const bugs = findBugs(file, text).filter(
      (bug) => !known.equivalents.some((entry) => isEquivalent(bug, entry)),
    );
    if (bugs.length === 0) return [];
    const tests = new Map([...direct, ...others].map((test) => [test, hashOfTest(suite, test)]));
    const source = hashOf(file, text);
    const before = kept.get(file) ?? null;
    return [
      {
        file,
        suite,
        place: at,
        fixes: fixesOf.get(file) ?? 0,
        bugs,
        direct,
        others,
        tests,
        source,
        kept: before,
      },
    ];
  });
  const possible = new Map(
    [...Map.groupBy(sources, (one) => one.place)]
      .toSorted(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, all]) => [name, all.flatMap(({ bugs }) => bugs)]),
  );
  // An entry's bug is searched in the file as it is: it was filtered out above.
  const matching = (entry: Equivalent): number => {
    const suite = suites.find(({ files }) => files.has(entry.file));
    return findBugs(entry.file, suite?.files.get(entry.file) ?? "").filter((bug) =>
      isEquivalent(bug, entry),
    ).length;
  };
  return { sources, possible, escaped: escapedBy(fixes, place), matching };
};

/** Bugs to try in one file, and the tests to try each with. */
type Work = {
  readonly of: Source;
  /** What is known without trying anything. */
  readonly known: readonly Tried[];
  readonly bugs: readonly { readonly bug: Bug; readonly only: ReadonlySet<string> | null }[];
};

/** Samples wanted of each item, above the least it needs: some bugs won't count. */
const SAMPLES_EACH = definition.coverage.minSamples * 1.5;

/** What the round does in each file: nothing, only what changed, or new bugs. */
const planOf = (
  sources: readonly Source[],
  possible: ReadonlyMap<string, readonly Bug[]>,
  escaped: ReadonlyMap<string, number>,
) => {
  const done: Work[] = [];
  const refresh: Work[] = [];
  const unknown: Source[] = [];
  const taken = new Map([...possible.keys()].map((place) => [place, new Map<Kind, number>()]));
  // The places where the most bugs escaped first, down to the file.
  const ordered = shuffled(sources, seed, ({ file }) => file).toSorted(
    (a, b) => b.fixes - a.fixes || (escaped.get(b.place) ?? 0) - (escaped.get(a.place) ?? 0),
  );
  for (const of of ordered) {
    const same = of.kept?.source === of.source ? stillKnown(of.kept, of.tests) : null;
    const open = ({ file, start, end, text }: Bug): boolean =>
      of.bugs.some(
        (bug) => bug.file === file && bug.start === start && bug.end === end && bug.text === text,
      );
    const kept = same?.known.filter(({ bug }) => open(bug)) ?? [];
    const unmet = new Set(same?.unmet);
    const bugs = [
      ...(same?.again ?? []).filter(open).map((bug) => ({ bug, only: null })),
      ...kept
        .filter(({ by }) => by === null && unmet.size > 0)
        .map(({ bug }) => ({ bug, only: unmet })),
    ];
    if (kept.length + bugs.length === 0) {
      unknown.push(of);
      continue;
    }
    const kinds = taken.get(of.place)!;
    for (const { bug } of [...kept, ...bugs.filter(({ only }) => only === null)])
      kinds.set(bug.kind, (kinds.get(bug.kind) ?? 0) + 1);
    if (bugs.length === 0) done.push({ of, known: kept, bugs });
    else
      refresh.push({ of, known: kept.filter(({ by }) => by !== null || unmet.size === 0), bugs });
  }
  const fresh = unknown.slice(0, Number(values.files)).map((of): Work => {
    const all = possible.get(of.place) ?? [];
    const files = new Set(all.map(({ file }) => file)).size;
    const each = Math.ceil((SAMPLES_EACH * itemsOf(of.place, all).length) / files);
    const bugs = pickBugs(of.bugs, each, seed, taken.get(of.place)!);
    return { of, known: [], bugs: bugs.map((bug) => ({ bug, only: null })) };
  });
  return { done, refresh, fresh };
};

const resultOf = ({ file, place, fixes, tests }: Source, at: string, bugs: readonly Tried[]) =>
  ({ file, place, at, fixes, tests: tests.size, bugs }) satisfies FileResult;

const measureIn = async (copies: Copies) => {
  const [first = ""] = copies.dirs;
  const maker = makerOf();
  // A day early, so what a round reports isn't too old by the time it is judged.
  const oldest = started - (definition.coverage.maxAgeDays - 1) * DAY;
  const kept = readKept(memory, maker, oldest);
  const { sources, possible, escaped, matching } = readSources(first, kept);
  if (values.inventory) return inventoryOf({ possible, escaped });

  const actions = readActions().catch((error: unknown) => ({
    falseFailures: null,
    ciMinutes: null,
    notes: [`GitHub Actions couldn't be read: ${lines((error as Error).message)[0]}`],
  }));

  const { done, refresh, fresh } = planOf(sources, possible, escaped);
  const results = done.map(({ of, known: bugs }) => resultOf(of, of.kept!.at, bugs));
  const uncounted: string[] = [];
  const now = new Date(started).toISOString();
  let brokenCopies = 0;
  let outOfTime = 0;
  const judge = makeJudge(copies, deadline, {
    slow: new Map(known.slow.map(({ file, cpuSeconds }) => [file, cpuSeconds])),
    bugs: new Map(
      [...refresh, ...fresh].map(({ of, bugs }) => [of.file, bugs.map(({ bug }) => bug)]),
    ),
  });
  const planned = new Set(fresh.map(({ of }) => of.file));
  let measured = 0;
  await inCopies(copies, [...refresh, ...fresh], async ({ of, known: before, bugs }, copy) => {
    const verdicts: { bug: Bug; only: ReadonlySet<string> | null; verdict: Verdict }[] = [];
    for (const { bug, only } of bugs) {
      const some = (tests: readonly string[]) =>
        only === null ? tests : tests.filter((test) => only.has(test));
      const verdict = await judge(copy, of.suite, bug, {
        direct: some(of.direct),
        others: some(of.others),
      });
      if (verdict.is === "copy broken") {
        brokenCopies += 1;
        return false;
      }
      if (verdict.is === "out of time") {
        outOfTime += 1;
        return true;
      }
      verdicts.push({ bug, only, verdict });
    }
    const unmet = new Set<string>();
    const found = verdicts.flatMap(({ bug, only, verdict }): Tried[] => {
      if (verdict.is === "uncounted") {
        uncounted.push(verdict.why);
        // The tests before still missed it. The new ones couldn't tell, so a later round asks again.
        for (const test of only ?? []) unmet.add(test);
        if (only !== null) return [{ bug, by: null }];
      }
      if (verdict.is === "caught") return [{ bug, by: verdict.by }];
      return verdict.is === "missed" ? [{ bug, by: null }] : [];
    });
    const all = [...before, ...found];
    if (all.length === 0) return true;
    // What is only brought up to date is as old as its first result.
    const at = planned.has(of.file) ? now : of.kept!.at;
    const { file, source } = of;
    const tests = [...of.tests].flatMap(([test, hash]) => (unmet.has(test) ? [] : [hash]));
    keep(memory, { file, at, maker, source, tests, bugs: all });
    results.push(resultOf(of, at, all));
    if (planned.has(file)) measured += 1;
    return true;
  });

  const equivalents = known.equivalents.map((entry) => ({
    where: `${entry.file}: ${entry.before}`,
    matches: matching(entry),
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
  const remembered = sources.filter((one) => one.kept !== null);
  const counts = new Set(results.map(({ file }) => file));
  return buildReport({
    commit,
    seed,
    possible,
    results,
    before: remembered.map(({ place }) => place),
    measured,
    outdated: remembered.filter(({ file }) => planned.has(file) || !counts.has(file)).length,
    uncounted,
    escaped,
    ...read,
    notes: [
      `The round took ${Math.round((Date.now() - started) / 6000) / 10} minutes`,
      ...(outOfTime > 0 ? [`No time for ${outOfTime} of the files picked`] : []),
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
