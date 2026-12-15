// Runs the workspace's node:test suites: every package's at once instead of one after another,
// one CI shard of them, or only the tests a change can reach.
//   node scripts/ci/run-tests.ts                    every test, all packages in parallel
//   node scripts/ci/run-tests.ts --affected [base]  the tests a change since base can reach
//                                                   (default: its merge-base with origin/main,
//                                                   plus uncommitted and untracked files)
//   node scripts/ci/run-tests.ts --shard 2/4        the second of four balanced CI shards
//   --packages apps/mobile,.  only these package folders ("." is the root's scripts tests)
//   --list                    print the selection instead of running it
// Each package runs its own "test" script's node options in its own folder, with the selected
// files in place of its patterns. A test is reached when it imports a changed file, directly or
// through other files and @wave/* packages; a test that reads files or runs programs (a scanner)
// runs whenever its package, or a workspace package it depends on, changed. A change to a
// package.json, the lockfile, a tsconfig, a patch or this script runs everything.
//   --time-margin 1.5         multiply every time ceiling (default 4)
//   --retry-slow-files       local gate only, recheck each slow file once on its own
//   --times                   print every test file's time
// Every run times each test file against its ceiling: 5 s, or the time test-ceilings.json gives
// it (docs/test-ceilings.md). On CI (CI set) or with --shard a file over its ceiling fails the
// run; a local run prints it as a warning. Shards are balanced by those times.
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { globSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { dirname, join, posix, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** A workspace package's tests, with paths relative to the repository root, in posix form. */
export type Suite = {
  dir: string; // "apps/mobile", or "." for the root's scripts tests
  name: string;
  options: string[]; // node options from its test script, besides --test
  tests: string[];
  workspaceDeps: string[]; // dirs of the @wave/* packages it depends on
};

const codeFile = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;

/** Splits a package's "test" script into node's options and its file patterns. */
export const parseTestCommand = (script: string): { options: string[]; patterns: string[] } => {
  const command = script
    .split("&&")
    .map((part) => part.trim())
    .find((part) => /^node\s/.test(part) && /\s--test(?:\s|$)/.test(part));
  if (command === undefined) throw new Error(`Not a node --test script: ${script}`);
  const tokens = [...command.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(
    (m) => m[1] ?? m[2] ?? m[3] ?? "",
  );
  const options: string[] = [];
  const patterns: string[] = [];
  for (const token of tokens.slice(1)) {
    if (token === "--test") continue;
    (token.startsWith("-") ? options : patterns).push(token);
  }
  return { options, patterns };
};

// node --test's own patterns when a script names none.
const defaultPatterns = ["**/*.test.", "**/*-test.", "**/*_test.", "**/test-*.", "**/test."]
  .map((p) => `${p}{cjs,mjs,js,ts,mts,cts}`)
  .concat("**/test/**/*.{cjs,mjs,js,ts,mts,cts}");

/** Every module specifier a source names: static and dynamic imports, re-exports, requires and
 *  new URL(…, import.meta.url). Over-matching (say, inside a comment) only selects more tests. */
export const importSpecifiers = (source: string): string[] => {
  const found = new Set<string>();
  const patterns = [
    /\b(?:import|export)\s[^'"`;]*?\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']/g,
    /\brequire\s*\(\s*["']([^"']+)["']/g,
    /\bnew\s+URL\s*\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url/g,
  ];
  for (const pattern of patterns) for (const m of source.matchAll(pattern)) found.add(m[1] ?? "");
  found.delete("");
  return [...found];
};

const scannerSource =
  /\b(?:readFileSync|readdirSync|globSync|readFile|readdir|glob|opendir|execFileSync|execSync|spawnSync|spawn|execFile|exec)\s*\(/;

/** A test that reads files or runs programs can depend on files no import names. */
export const isScanner = (source: string): boolean => scannerSource.test(source);

/** Files that change what every test sees. */
export const isGlobalChange = (file: string): boolean =>
  /(?:^|\/)package\.json$/.test(file) ||
  /(?:^|\/)tsconfig[^/]*\.json$/.test(file) ||
  /^(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|\.node-version|\.nvmrc)$/.test(file) ||
  file.startsWith("patches/") ||
  file === "scripts/ci/run-tests.ts";

export const needsGlobalTestMutex = (fullRun: boolean, changed: string[]): boolean =>
  fullRun || changed.some(isGlobalChange);

const ignoredChange = (file: string): boolean => file.endsWith(".md") || file.startsWith("docs/");

/** The suite a repository path belongs to: the deepest package folder holding it, else ".". */
const suiteOf = (suites: Suite[], file: string): Suite | undefined =>
  suites
    .filter((s) => s.dir !== "." && file.startsWith(`${s.dir}/`))
    .toSorted((a, b) => b.dir.length - a.dir.length)[0] ?? suites.find((s) => s.dir === ".");

/**
 * The tests a change reaches. `imports` maps each file reachable from a test to the files it
 * imports; `scanners` maps the tests that read files or run programs to their source.
 */
export const selectAffected = (input: {
  suites: Suite[];
  imports: Map<string, string[]>;
  scanners: Map<string, string>;
  changed: string[];
}): { tests: Set<string>; reason: string } => {
  const all = new Set(input.suites.flatMap((s) => s.tests));
  const changed = input.changed.filter((f) => !ignoredChange(f));
  const global = changed.find(isGlobalChange);
  if (global !== undefined) return { tests: all, reason: `${global} changed: every test` };
  if (changed.length === 0) return { tests: new Set(), reason: "nothing changed" };

  const importers = new Map<string, string[]>();
  for (const [file, deps] of input.imports)
    for (const dep of deps) importers.set(dep, [...(importers.get(dep) ?? []), file]);
  const reached = new Set<string>(changed);
  const queue = [...changed];
  while (queue.length > 0) {
    const file = queue.pop() ?? "";
    for (const importer of importers.get(file) ?? [])
      if (!reached.has(importer)) {
        reached.add(importer);
        queue.push(importer);
      }
  }
  const tests = new Set([...reached].filter((f) => all.has(f)));

  const touched = new Set(changed.map((f) => suiteOf(input.suites, f)?.dir));
  const packageDirs = input.suites.map((s) => s.dir).filter((d) => d !== ".");
  for (const suite of input.suites)
    for (const test of suite.tests) {
      const source = input.scanners.get(test);
      if (source === undefined) continue;
      // The root's scanners read the repository at large: they run for a change outside the
      // packages, or to a package their source names.
      const affected =
        suite.dir === "."
          ? touched.has(".") || packageDirs.some((d) => touched.has(d) && source.includes(d))
          : touched.has(suite.dir) || suite.workspaceDeps.some((d) => touched.has(d));
      if (affected) tests.add(test);
    }
  return { tests, reason: `${changed.length} changed files` };
};

const byPath = (a: { file: string }, b: { file: string }) => a.file.localeCompare(b.file);

/** Splits weighted files into n shards, heaviest first onto the lightest shard. Each heavy file
 *  starts a shard of its own, which no other heavy file joins; light files then fill it up to
 *  the other shards' level, since they run on the CPUs the heavy file leaves free. */
export const shardFiles = (
  files: { file: string; weight: number; heavy?: boolean }[],
  index: number,
  count: number,
) => {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    !Number.isInteger(index) ||
    index < 1 ||
    index > count
  )
    throw new Error(`Invalid shard ${index}/${count}`);
  const loads = Array.from({ length: count }, () => ({ weight: 0, files: [] as string[] }));
  const heavy = files.filter((f) => f.heavy === true).toSorted(byPath);
  const alone = heavy.length < count ? heavy : [];
  alone.forEach((f, i) => {
    const load = loads[i];
    if (load === undefined) return;
    load.weight += f.weight;
    load.files.push(f.file);
  });
  const ordered = files
    .filter((f) => !alone.includes(f))
    .toSorted((a, b) => b.weight - a.weight || byPath(a, b));
  for (const { file, weight } of ordered) {
    const lightest = loads.reduce((min, load) => (load.weight < min.weight ? load : min));
    lightest.weight += weight;
    lightest.files.push(file);
  }
  return new Set(loads[index - 1]?.files);
};

/** A test file's ceiling when test-ceilings.json doesn't list it. */
export const DEFAULT_CEILING_MS = 5000;

/** Seconds per file, for the files allowed over the default ceiling. */
export type Ceilings = Record<string, number>;

/** The files whose time went over their ceiling: the listed time, else 5 s. `margin` stretches
 *  every ceiling for a slower machine; the list itself never goes up to absorb one. */
export const timeViolations = (
  times: { file: string; ms: number }[],
  ceilings: Ceilings,
  margin = 1,
): { file: string; ms: number; ceilingMs: number }[] =>
  times
    .map(({ file, ms }) => {
      const listed = ceilings[file];
      const ceilingMs = (listed === undefined ? DEFAULT_CEILING_MS : listed * 1000) * margin;
      return { file, ms, ceilingMs };
    })
    .filter(({ ms, ceilingMs }) => ms > ceilingMs)
    .toSorted(byPath);

// What a file off the list weighs: about what most of them take on CI.
const defaultWeight = 2500;

// A heavy file (a Metro export) keeps the runner's CPUs busy for its whole run, so the light
// files in its shard wait on it instead of running beside it, while listed times were measured
// with a shard's files running side by side. Its time counts this many times over. Measured on
// CI: at 1x its shard took 183 s against 92-109 s for the others.
export const HEAVY_FACTOR = 12;

/** A file's shard weight: its listed time in ms, else a small default. A file marked
 *  "// ci: heavy" starts a shard no other heavy file joins, and weighs HEAVY_FACTOR times its
 *  time. */
export const weightOf = (file: string, source: string, ceilings: Ceilings) => {
  const listed = ceilings[file];
  const heavy = /^\/\/ ci: heavy\b/m.test(source);
  const time = listed === undefined ? defaultWeight : listed * 1000;
  return { file, weight: heavy ? time * HEAVY_FACTOR : time, heavy };
};

// --- The repository -------------------------------------------------------------------------

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const abs = (file: string) => join(root, ...file.split("/"));
const toPosix = (path: string) => path.split(sep).join("/");
const isFile = (file: string) => {
  try {
    return statSync(abs(file)).isFile();
  } catch {
    return false;
  }
};

// Suites that need POSIX programs or file modes; on Windows they run in WSL (scripts/gate.sh) or CI.
const posixOnly = new Set(["scripts/ci/autofix-patch.test.ts", "scripts/perf/adb.test.ts"]);
const posixOnlySuites = new Set(["apps/updates"]);

type PackageJson = {
  name?: string;
  scripts?: Record<string, string>;
  exports?: unknown;
  main?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
};
const readPackage = (dir: string): PackageJson =>
  JSON.parse(readFileSync(abs(posix.join(dir, "package.json")), "utf8")) as PackageJson;

const workspaceDirs = (): string[] =>
  ["apps", "packages"].flatMap((group) =>
    globSync(`${group}/*/package.json`, { cwd: root }).map((p) => posix.dirname(toPosix(p))),
  );

const listTests = (dir: string, patterns: string[]): string[] => {
  const cwd = abs(dir);
  const found = new Set<string>();
  for (const pattern of patterns.length > 0 ? patterns : defaultPatterns)
    for (const match of globSync(pattern, { cwd })) {
      const file = posix.join(dir, toPosix(match));
      if (!file.split("/").includes("node_modules") && codeFile.test(file)) found.add(file);
    }
  return [...found].toSorted();
};

export const loadSuites = (): Suite[] => {
  const packages = workspaceDirs().map((dir) => ({ dir, pkg: readPackage(dir) }));
  const byName = new Map(packages.map(({ dir, pkg }) => [pkg.name, dir]));
  const suites: Suite[] = [];
  for (const { dir, pkg } of [...packages, { dir: ".", pkg: readPackage(".") }]) {
    // The root's "test" runs this script; its own tests are "test:scripts".
    const script = dir === "." ? pkg.scripts?.["test:scripts"] : pkg.scripts?.test;
    if (script === undefined) continue;
    const { options, patterns } = parseTestCommand(script);
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies });
    suites.push({
      dir,
      name: pkg.name ?? dir,
      options,
      tests: listTests(dir, patterns),
      workspaceDeps: deps.flatMap((d) => byName.get(d) ?? []),
    });
  }
  return suites;
};

const exportTarget = (value: unknown): string | undefined => {
  if (typeof value === "string") return value;
  if (typeof value === "object" && value !== null) {
    const conditions = value as Record<string, unknown>;
    for (const key of ["import", "default", "node", ...Object.keys(conditions)]) {
      const target = exportTarget(conditions[key]);
      if (target !== undefined) return target;
    }
  }
  return undefined;
};

const workspaceEntries = () => {
  const entries = new Map<string, { dir: string; pkg: PackageJson }>();
  for (const dir of workspaceDirs()) {
    const pkg = readPackage(dir);
    if (pkg.name !== undefined) entries.set(pkg.name, { dir, pkg });
  }
  return entries;
};

const resolveWorkspace = (
  entries: ReturnType<typeof workspaceEntries>,
  specifier: string,
): string | undefined => {
  const name = specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");
  const entry = entries.get(name);
  if (entry === undefined) return undefined;
  const subpath = `.${specifier.slice(name.length)}`;
  const exports = entry.pkg.exports;
  let target: string | undefined;
  if (exports === undefined)
    target = subpath === "." ? (entry.pkg.main ?? "src/index.ts") : subpath;
  else if (typeof exports === "string") target = subpath === "." ? exports : undefined;
  else {
    const map = exports as Record<string, unknown>;
    target = exportTarget(map[subpath]);
    if (target === undefined)
      for (const [key, value] of Object.entries(map)) {
        const star = key.indexOf("*");
        if (star < 0) continue;
        const [before, after] = [key.slice(0, star), key.slice(star + 1)];
        if (subpath.startsWith(before) && subpath.endsWith(after)) {
          const middle = subpath.slice(before.length, subpath.length - after.length);
          target = exportTarget(value)?.replace("*", middle);
          break;
        }
      }
  }
  return target === undefined ? undefined : posix.normalize(posix.join(entry.dir, target));
};

const resolveFile = (file: string): string | undefined => {
  if (isFile(file)) return file;
  const stem = file.replace(/\.(?:js|jsx|mjs|cjs)$/, "");
  for (const candidate of [
    ...[".ts", ".tsx", ".mts", ".cts", ".js", ".mjs"].map((ext) => stem + ext),
    ...["index.ts", "index.tsx", "index.js"].map((index) => posix.join(file, index)),
  ])
    if (isFile(candidate)) return candidate;
  return undefined;
};

/** Every file reachable from the tests, with the repository files it imports. */
export const importGraph = (tests: string[]): Map<string, string[]> => {
  const entries = workspaceEntries();
  const graph = new Map<string, string[]>();
  const queue = [...tests];
  while (queue.length > 0) {
    const file = queue.pop() ?? "";
    if (graph.has(file)) continue;
    const deps: string[] = [];
    if (codeFile.test(file)) {
      for (const specifier of importSpecifiers(readFileSync(abs(file), "utf8"))) {
        const clean = specifier.replace(/[?#].*$/, "");
        const target = clean.startsWith(".")
          ? posix.normalize(posix.join(posix.dirname(file), clean))
          : resolveWorkspace(entries, clean);
        const resolved = target === undefined ? undefined : resolveFile(target);
        if (resolved !== undefined && !resolved.startsWith("..")) deps.push(resolved);
      }
    }
    graph.set(file, deps);
    for (const dep of deps) if (!graph.has(dep)) queue.push(dep);
  }
  return graph;
};

const git = (...args: string[]) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", windowsHide: true })
    .split("\n")
    .filter(Boolean);

const changedSince = (base: string): string[] => {
  const [mergeBase] = git("merge-base", base, "HEAD");
  if (mergeBase === undefined) throw new Error(`No merge-base with ${base}`);
  return [
    ...new Set([
      ...git("diff", "--name-only", "--no-renames", mergeBase),
      ...git("ls-files", "--others", "--exclude-standard"),
    ]),
  ];
};

const loadCeilings = (): Ceilings =>
  JSON.parse(readFileSync(abs("scripts/ci/test-ceilings.json"), "utf8")) as Ceilings;

const reporter = pathToFileURL(join(root, "scripts", "ci", "file-times-reporter.mjs")).href;

/** Each file's time, from the lines file-times-reporter.mjs wrote, relative to `repo`. A line
 *  that isn't a whole time, such as the last one of a suite that was killed mid-write, is
 *  skipped. */
export const parseTimes = (text: string, repo: string): { file: string; ms: number }[] =>
  text.split("\n").flatMap((line) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      return [];
    }
    if (typeof parsed !== "object" || parsed === null) return [];
    const { file, ms } = parsed as { file?: unknown; ms?: unknown };
    if (typeof file !== "string" || typeof ms !== "number") return [];
    return [{ file: toPosix(relative(repo, file)), ms }];
  });

const readTimes = (out: string): { file: string; ms: number }[] => {
  let text = "";
  try {
    text = readFileSync(out, "utf8");
  } catch {
    return [];
  }
  return parseTimes(text, root);
};

/** Whether a file over its time ceiling fails the run: on CI, and in a CI shard, where the
 *  ceilings were measured. A local run only warns, since a busy PC can run twice as slow. */
export const timesFail = ({
  ci,
  shard,
}: {
  ci: string | undefined;
  shard: string | undefined;
}): boolean => Boolean(ci) || shard !== undefined;

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

const run = (suite: Suite, files: string[], timesOut: string): Promise<number> =>
  new Promise((resolve) => {
    const cwd = abs(suite.dir);
    const args = [
      ...suite.options,
      "--test",
      "--test-reporter=spec",
      "--test-reporter-destination=stdout",
      `--test-reporter=${reporter}`,
      `--test-reporter-destination=${timesOut}`,
      ...files.map((f) => toPosix(relative(cwd, abs(f)))),
    ];
    const child = spawn(process.execPath, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    const prefix = `${suite.dir === "." ? "scripts" : suite.dir} test: `;
    for (const stream of [child.stdout, child.stderr]) {
      let rest = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk: string) => {
        const lines = (rest + chunk).split("\n");
        rest = lines.pop() ?? "";
        for (const line of lines) process.stdout.write(prefix + line + "\n");
      });
      stream.on("end", () => {
        if (rest !== "") process.stdout.write(prefix + rest + "\n");
      });
    }
    child.on("close", (code) => resolve(code ?? 1));
  });

// Each gate fixture starts dozens of child processes. Running it alongside all packages
// measures runner contention. Keep its shard, reporter, exit status and ceiling intact.
export const scheduleTests = (selected: { suite: Suite; files: string[] }[]) => {
  const isolated = new Set(["scripts/ci/gate.test.ts", "scripts/ci/gate-reuse.test.ts"]);
  return selected.flatMap(({ suite, files }) => {
    const shared = files.filter((file) => !isolated.has(file));
    const tasks = files
      .filter((file) => isolated.has(file))
      .map((file) => ({ suite, files: [file], alone: true }));
    if (shared.length) tasks.push({ suite, files: shared, alone: false });
    return tasks;
  });
};

type TestExecution = { code: number; times: { file: string; ms: number }[] };
type Execute = (suite: Suite, files: string[]) => Promise<TestExecution>;

const completeTimes = (files: string[], { times }: TestExecution) => {
  const pending = new Set(files);
  return (
    times.every(({ file, ms }) => Number.isFinite(ms) && ms >= 0 && pending.delete(file)) &&
    pending.size === 0
  );
};

export const executeTests = async (
  plan: ReturnType<typeof scheduleTests>,
  policy: { ceilings: Ceilings; margin: number; retrySlowFiles: boolean },
  execute: Execute,
) => {
  const results: TestExecution[] = [];
  const start = async (i: number) => {
    const task = plan[i]!;
    results[i] = await execute(task.suite, task.files);
  };
  for (const [i, task] of plan.entries()) if (task.alone) await start(i);
  await Promise.all(plan.map((task, i) => (task.alone ? undefined : start(i))));
  const times = results.flatMap((result) => result.times);
  const failedSuites = plan.filter((_, i) => results[i]?.code !== 0).map((p) => p.suite.dir);
  const missing = policy.retrySlowFiles
    ? plan
        .filter((task, i) => !completeTimes(task.files, results[i]!))
        .map((task) => task.suite.dir)
    : [];
  const over = timeViolations(times, policy.ceilings, policy.margin);
  const retries: { file: string; ms: number | undefined; passed: boolean }[] = [];
  if (policy.retrySlowFiles && failedSuites.length === 0 && missing.length === 0) {
    for (const { file, ceilingMs } of over) {
      const task = plan.find((t) => t.files.includes(file))!;
      const result = await execute(task.suite, [file]);
      const ms = result.times[0]?.ms;
      retries.push({
        file,
        ms,
        passed:
          result.code === 0 && completeTimes([file], result) && ms !== undefined && ms <= ceilingMs,
      });
    }
  }
  const failed = missing.length > 0 || failedSuites.length > 0 || retries.some((r) => !r.passed);
  return { times, over, failedSuites, retries, failed, missing };
};

const main = async () => {
  const args = process.argv.slice(2);
  const flag = (name: string) => args.includes(name);
  const value = (name: string) => {
    const i = args.indexOf(name);
    const next = args[i + 1];
    return i >= 0 && next !== undefined && !next.startsWith("--") ? next : undefined;
  };

  const affected = flag("--affected");
  const changed = affected ? changedSince(value("--affected") ?? "origin/main") : [];
  if (
    process.env.WAVE_NEON_2280_TEST_MUTEX !== "held" &&
    needsGlobalTestMutex(!affected, changed)
  ) {
    const mutex = fileURLToPath(new URL("./test-mutex.ts", import.meta.url));
    const result = spawnSync(
      process.execPath,
      [mutex, "WaveNeon2280Tests", "--", process.execPath, ...process.argv.slice(1)],
      {
        stdio: "inherit",
        windowsHide: true,
        env: { ...process.env, WAVE_NEON_2280_TEST_MUTEX: "held" },
      },
    );
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
    return;
  }

  const ceilings = loadCeilings();
  const marginArg = value("--time-margin");
  // A file's time on CI's runners swings past twice its usual one with what shares the shard.
  const margin = marginArg !== undefined ? Number(marginArg) : 4;
  if (!(margin >= 1)) throw new Error(`Invalid --time-margin ${marginArg}`);
  let suites = loadSuites();
  const only = value("--packages");
  if (only !== undefined) {
    const dirs = new Set(only.split(",").map((d) => d.replace(/\/$/, "")));
    suites = suites.filter((s) => dirs.has(s.dir));
  }
  if (process.platform === "win32") {
    const skipped = suites.filter((s) => posixOnlySuites.has(s.dir)).map((s) => s.dir);
    suites = suites
      .filter((s) => !posixOnlySuites.has(s.dir))
      .map((s) => ({ ...s, tests: s.tests.filter((t) => !posixOnly.has(t)) }));
    console.log(
      `On Windows, skipping POSIX-only suites (${[...skipped, ...posixOnly].join(", ")}).`,
    );
  }

  let selected = new Set(suites.flatMap((s) => s.tests));
  if (flag("--affected")) {
    const tests = [...selected];
    const scanners = new Map<string, string>();
    for (const test of tests) {
      const source = readFileSync(abs(test), "utf8");
      if (isScanner(source)) scanners.set(test, source);
    }
    const result = selectAffected({
      suites,
      imports: importGraph(tests),
      scanners,
      changed,
    });
    selected = result.tests;
    console.log(`Affected: ${result.reason}; ${selected.size} of ${tests.length} test files.`);
  }
  const shard = value("--shard");
  if (shard !== undefined) {
    const [index, count] = shard.split("/").map(Number);
    const files = [...selected].map((f) => weightOf(f, readFileSync(abs(f), "utf8"), ceilings));
    selected = shardFiles(files, index ?? 0, count ?? 0);
    console.log(`Shard ${shard}: ${selected.size} test files.`);
  }

  const plan = scheduleTests(
    suites
      .map((suite) => ({ suite, files: suite.tests.filter((t) => selected.has(t)) }))
      .filter((p) => p.files.length > 0),
  );
  for (const { suite, files } of plan) console.log(`  ${suite.dir}: ${files.length}`);
  if (flag("--list")) {
    for (const { files } of plan) for (const file of files) console.log(file);
    return;
  }
  if (plan.length === 0) return;
  console.log(`Running on ${cpus().length} CPUs.`);
  const timesDir = mkdtempSync(join(tmpdir(), "wave-test-times-"));
  const retrySlowFiles =
    flag("--retry-slow-files") && shard !== undefined && process.env.GITHUB_ACTIONS !== "true";
  let attempt = 0;
  const { times, over, failedSuites, retries, failed, missing } = await executeTests(
    plan,
    { ceilings, margin, retrySlowFiles },
    async (suite, files) => {
      const path = join(timesDir, String(attempt++) + ".jsonl");
      const code = await run(suite, files, path);
      return { code, times: readTimes(path) };
    },
  ).finally(() => rmSync(timesDir, { recursive: true, force: true }));

  console.log("\nSlowest test files:");
  for (const { file, ms } of times.toSorted((a, b) => b.ms - a.ms).slice(0, 15))
    console.log(`  ${seconds(ms)}  ${file}`);
  if (flag("--times")) {
    console.log("\nEvery test file's time:");
    for (const { file, ms } of times.toSorted(byPath)) console.log(`time ${ms.toFixed(0)} ${file}`);
  }
  if (failedSuites.length) console.error("Failed: " + failedSuites.join(", "));
  if (missing.length)
    console.error("Missing or invalid file timing evidence: " + missing.join(", "));
  const overFails = timesFail({ ci: process.env.CI, shard });
  if (over.length > 0) {
    console.error(
      `\n${overFails ? "Over" : "Warning, not a failure off CI: over"} their time ceiling${margin === 1 ? "" : ` (margin ×${margin})`}, see docs/test-ceilings.md:`,
    );
    for (const { file, ms, ceilingMs } of over)
      console.error(`  ${file}: took ${seconds(ms)}, ceiling ${seconds(ceilingMs)}`);
  }
  for (const { file, ms, passed } of retries) {
    const outcome = passed ? "transient slowdown, passed in isolation" : "failed in isolation";
    console.error(
      "  " +
        file +
        ": " +
        outcome +
        " (" +
        (ms === undefined ? "missing timing" : seconds(ms)) +
        ")",
    );
  }
  if (failed || (overFails && over.length > retries.length)) process.exitCode = 1;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
