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
// through other files and @wave/* packages; a test that reads files or runs programs, or imports a
// helper that lists a folder (a scanner), runs whenever its package, or a workspace package it
// depends on, changed. A change to a root package.json or tsconfig, the lockfile or this script
// runs everything; one to a package's own, or to a patch, runs every package's tests and the
// root's scripts tests that name what changed. A test with a "// ci: always" line runs for every change, docs included.
//   --times                   print every test file's time
//   --jobs 8                  optionally share a test process limit across suites
// Every run records each test file's time for diagnostics; shards are balanced by historical times.
// A suite whose test script passes --test-isolation=none runs all its files in one process, which
// loads each module once. By default all suites start together and Node chooses concurrency for
// each process-per-file suite. Only an explicit --jobs divides a budget across suites.
import { spawn, execFileSync } from "node:child_process";
import { globSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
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

const readSource = (file: string): string => readFileSync(abs(file), "utf8");

/** A test marked "// ci: always" checks docs or the whole repo, so any change can break it. */
const alwaysRuns = (source: string): boolean => /^\/\/ ci: always\b/m.test(source);

const listsFolder = /\b(?:readdirSync|globSync|readdir|glob|opendir)\s*\(/;

/**
 * The scanners among `tests`, those marked always included, each with the source that says what it reads: its own, plus the
 * modules it imports directly that list a folder. Reading a named file or running a program
 * doesn't count in a helper: shared harnesses do that, and they would make scanners of hundreds
 * of ordinary tests. Nor does a module further down, which is mostly the code under test.
 */
export const findScanners = (
  tests: string[],
  imports: Map<string, string[]>,
  read: (file: string) => string = readSource,
): Map<string, string> => {
  const scanners = new Map<string, string>();
  for (const test of tests) {
    const source = read(test);
    const helpers = (imports.get(test) ?? [])
      .filter((file) => codeFile.test(file))
      .map(read)
      .filter((helper) => listsFolder.test(helper));
    if (alwaysRuns(source) || isScanner(source) || helpers.length > 0)
      scanners.set(test, [source, ...helpers].join("\n"));
  }
  return scanners;
};

/** Files that change what every test sees. */
export const isGlobalChange = (file: string): boolean =>
  /(?:^|\/)package\.json$/.test(file) ||
  /(?:^|\/)tsconfig[^/]*\.json$/.test(file) ||
  /^(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|\.node-version|\.nvmrc)$/.test(file) ||
  file.startsWith("patches/") ||
  file === "scripts/ci/run-tests.ts";

/** A global change that only packages see: a package's own manifest or tsconfig, or a patch to one
 *  of its dependencies. The root's scripts tests don't build on those. */
const isPackagesChange = (file: string): boolean => /^(?:apps|packages|patches)\//.test(file);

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
  const globals = changed.filter(isGlobalChange);
  const everywhere = globals.find((f) => !isPackagesChange(f));
  if (everywhere !== undefined) return { tests: all, reason: `${everywhere} changed: every test` };
  const tests = new Set(
    [...input.scanners].flatMap(([t, source]) => (alwaysRuns(source) ? [t] : [])),
  );
  if (globals.length > 0)
    for (const suite of input.suites)
      if (suite.dir !== ".") for (const test of suite.tests) tests.add(test);
  if (changed.length === 0) return { tests, reason: "no code changed" };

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
  for (const file of reached) if (all.has(file)) tests.add(file);

  const patched = changed.some((f) => f.startsWith("patches/"));
  const touched = new Set(
    changed.filter((f) => !f.startsWith("patches/")).map((f) => suiteOf(input.suites, f)?.dir),
  );
  const packageDirs = input.suites.map((s) => s.dir).filter((d) => d !== ".");
  for (const suite of input.suites)
    for (const test of suite.tests) {
      const source = input.scanners.get(test);
      if (source === undefined) continue;
      // The root's scanners read the repository at large: they run for a change outside the
      // packages, or to a package their source names.
      const affected =
        suite.dir === "."
          ? touched.has(".") ||
            (patched && source.includes("patches")) ||
            packageDirs.some((d) => touched.has(d) && source.includes(d))
          : touched.has(suite.dir) || suite.workspaceDeps.some((d) => touched.has(d));
      if (affected) tests.add(test);
    }
  const reason = `${changed.length} changed files`;
  return {
    tests,
    reason: globals.length > 0 ? `${reason}, ${globals[0]} among them: every package` : reason,
  };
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

/** Historical file times in seconds, used only to balance CI shards. */
export type FileWeights = Record<string, number>;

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
export const weightOf = (file: string, source: string, weights: FileWeights) => {
  const listed = weights[file];
  const heavy = /^\/\/ ci: heavy\b/m.test(source);
  const time = listed === undefined ? defaultWeight : listed * 1000;
  return { file, weight: heavy ? time * HEAVY_FACTOR : time, heavy };
};

// --- Running ---------------------------------------------------------------------------------

/** Whether a suite runs all its files in one process: its test script says --test-isolation=none. */
export const runsInOneProcess = (suite: Pick<Suite, "options">): boolean =>
  suite.options.includes("--test-isolation=none");

/** How many test processes each suite may run at once, so that together they stay within `jobs`:
 *  a suite in one process uses one, and the process-per-file suites split the rest. Each suite
 *  gets at least one. */
export const jobShares = (suites: Pick<Suite, "options">[], jobs: number): number[] => {
  const perFile = suites.filter((s) => !runsInOneProcess(s)).length;
  const rest = jobs - (suites.length - perFile);
  return suites.map((s) =>
    runsInOneProcess(s) ? 1 : Math.max(1, Math.floor(rest / Math.max(1, perFile))),
  );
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

// Suites that need POSIX programs or file modes; CI runs these on Linux. The tests of lane.sh and
// merge-ticket.sh are here for their hundreds of shell processes, which stall a Windows machine
// that several lanes share: when you change one of those scripts, run its test file directly.
const posixOnly = new Set([
  "scripts/ci/autofix-patch.test.ts",
  "scripts/ci/lane.test.ts",
  "scripts/ci/merge-ticket.test.ts",
  "scripts/perf/adb.test.ts",
]);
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

const loadFileWeights = (): FileWeights =>
  JSON.parse(readFileSync(abs("scripts/ci/test-shard-weights.json"), "utf8")) as FileWeights;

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

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

// Where process-per-file suites keep node's compile cache, unless NODE_COMPILE_CACHE says.
const compileCache = join(root, "node_modules", ".cache", "node-compile");

const run = (
  suite: Suite,
  files: string[],
  jobs: number | undefined,
  timesOut: string,
): Promise<number> =>
  new Promise((resolve) => {
    const cwd = abs(suite.dir);
    const oneProcess = runsInOneProcess(suite);
    const args = [
      ...suite.options,
      "--test",
      ...(oneProcess || jobs === undefined ? [] : [`--test-concurrency=${jobs}`]),
      "--test-reporter=spec",
      "--test-reporter-destination=stdout",
      `--test-reporter=${reporter}`,
      `--test-reporter-destination=${timesOut}`,
      ...files.map((f) => toPosix(relative(cwd, abs(f)))),
    ];
    const child = spawn(process.execPath, args, {
      cwd,
      env: oneProcess ? process.env : { NODE_COMPILE_CACHE: compileCache, ...process.env },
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

type TestExecution = { code: number; times: { file: string; ms: number }[] };
type Execute = (suite: Suite, files: string[], jobs: number | undefined) => Promise<TestExecution>;

const completeTimes = (files: string[], { times }: TestExecution) => {
  const pending = new Set(files);
  return (
    times.every(({ file, ms }) => Number.isFinite(ms) && ms >= 0 && pending.delete(file)) &&
    pending.size === 0
  );
};

export const executeTests = async (
  plan: { suite: Suite; files: string[] }[],
  jobs: number | undefined,
  execute: Execute,
) => {
  const shares =
    jobs === undefined
      ? []
      : jobShares(
          plan.map((p) => p.suite),
          jobs,
        );
  const results: TestExecution[] = [];
  let next = 0;
  const worker = async () => {
    while (next < plan.length) {
      const i = next++;
      const { suite, files } = plan[i]!;
      results[i] = await execute(suite, files, shares[i]);
    }
  };
  await Promise.all(
    Array.from({ length: jobs === undefined ? plan.length : Math.min(jobs, plan.length) }, worker),
  );
  const times = results.flatMap((result) => result.times);
  const failedSuites = plan.filter((_, i) => results[i]?.code !== 0).map((p) => p.suite.dir);
  const missing = plan
    .filter((task, i) => !completeTimes(task.files, results[i]!))
    .map((task) => task.suite.dir);
  return { times, failedSuites, failed: missing.length > 0 || failedSuites.length > 0, missing };
};

const main = async () => {
  const args = process.argv.slice(2);
  const flag = (name: string) => args.includes(name);
  const value = (name: string) => {
    const i = args.indexOf(name);
    const next = args[i + 1];
    return i >= 0 && next !== undefined && !next.startsWith("--") ? next : undefined;
  };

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
      `On Windows, leaving these suites to CI (${[...skipped, ...posixOnly].join(", ")}).`,
    );
  }

  let selected = new Set(suites.flatMap((s) => s.tests));
  if (flag("--affected")) {
    const tests = [...selected];
    const imports = importGraph(tests);
    const result = selectAffected({
      suites,
      imports,
      scanners: findScanners(tests, imports),
      changed: changedSince(value("--affected") ?? "origin/main"),
    });
    selected = result.tests;
    console.log(`Affected: ${result.reason}; ${selected.size} of ${tests.length} test files.`);
  }
  const shard = value("--shard");
  if (shard !== undefined) {
    const weights = loadFileWeights();
    const [index, count] = shard.split("/").map(Number);
    const files = [...selected].map((f) => weightOf(f, readFileSync(abs(f), "utf8"), weights));
    selected = shardFiles(files, index ?? 0, count ?? 0);
    console.log(`Shard ${shard}: ${selected.size} test files.`);
  }

  const plan = suites
    .map((suite) => ({ suite, files: suite.tests.filter((t) => selected.has(t)) }))
    .filter((p) => p.files.length > 0);
  for (const { suite, files } of plan) console.log(`  ${suite.dir}: ${files.length}`);
  if (flag("--list")) {
    for (const { files } of plan) for (const file of files) console.log(file);
    return;
  }
  if (plan.length === 0) return;
  const jobs = flag("--jobs") ? Number(value("--jobs")) : undefined;
  if (jobs !== undefined) {
    if (!Number.isSafeInteger(jobs) || jobs < 1)
      throw new Error(`Invalid --jobs ${value("--jobs")}`);
    console.log(`Running at most ${jobs} test processes at once.`);
  }
  const timesDir = mkdtempSync(join(tmpdir(), "wave-test-times-"));
  let attempt = 0;
  const { times, failedSuites, failed, missing } = await executeTests(
    plan,
    jobs,
    async (suite, files, suiteJobs) => {
      const path = join(timesDir, String(attempt++) + ".jsonl");
      const code = await run(suite, files, suiteJobs, path);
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
  if (failed) process.exitCode = 1;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
