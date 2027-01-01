import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseDefinition, parseReport, type Report } from "../format.ts";

const measure = fileURLToPath(new URL("./measure.ts", import.meta.url));

/** An invented repository: Core has one tested function and one whose test can't fail. */
const FILES = {
  "package.json": JSON.stringify({
    type: "module",
    scripts: { "test:scripts": 'node --test "scripts/ci/*.test.ts"' },
  }),
  "packages/core/package.json":
    '{ "name": "@wave/core", "type": "module", "scripts": { "test": "node --test --test-isolation=none" } }',
  "packages/core/src/index.ts":
    'export { max } from "./max.ts";\nexport { min } from "./min.ts";\nexport { loop } from "./loop.ts";',
  "packages/core/src/max.ts": "export const max = (a: number, b: number) => (a > b ? a : b);\n",
  "packages/core/src/max.test.ts": `import assert from "node:assert/strict";
import test from "node:test";
import { max } from "./index.ts";
test("max", () => assert.deepEqual([max(1, 2), max(2, 1)], [2, 1 + 1]));`,
  "packages/core/src/min.ts": "export const min = (a: number, b: number) => (a < b ? a : b);\n",
  "packages/core/src/min.test.ts": `import test from "node:test";
import { min } from "./index.ts";
test("min", () => void min(1, 2));`,
  "packages/core/src/loop.ts": "export const loop = 1;\n",
  "scripts/ci/tool.ts": "if (process.argv[2]) console.log(process.argv[2]);\n",
  "scripts/ci/tool.test.ts": `import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
test("tool", () => {
  const said = spawnSync(process.execPath, ["scripts/ci/tool.ts"], { encoding: "utf8", env: {}, windowsHide: true });
  assert.equal(said.stdout, "");
});`,
  "scripts/ci/alone.ts": "export const alone = true;\n",
  "scripts/ci/slow.ts": "export const slow = true;\n",
  "scripts/ci/slow.test.ts": 'import "./slow.ts";',
  "scripts/ci/broken.ts": "export const broken = true;\n",
  "scripts/ci/broken.test.ts": 'import "./broken.ts";\nthrow new Error("not here");',
};

const RUNS = [
  [1, "failure"],
  [2, "success"],
].map(([id, conclusion]) => ({
  id,
  name: "CI",
  head_sha: "a",
  event: "pull_request",
  run_attempt: 1,
  conclusion,
  run_started_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:07:00Z",
}));

/** Without what a git hook sets, which would lead git to the real repository. */
const environment = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)),
);

const setUp = (t: TestContext, files: Readonly<Record<string, string>> = FILES) => {
  const dir = mkdtempSync(join(realpathSync.native(tmpdir()), "wave-measure-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10 }));
  const root = join(dir, "repo");
  const temp = join(dir, "temp");
  mkdirSync(temp);
  const write = (file: string, text: string): void => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  for (const [file, text] of Object.entries(files)) write(file, text);
  const git = (...args: string[]): string =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
      env: environment,
    });
  git("init", "-q", "-b", "main");
  git("config", "core.autocrlf", "false");
  git("add", ".");
  git("commit", "-qm", "Start");
  git("checkout", "-qb", "fix/1-watch");
  write("apps/watch/src/main.ts", "export {};\n");
  git("add", ".");
  git("commit", "-qm", "Fix the watch");
  git("checkout", "-q", "main");
  git(
    "merge",
    "-q",
    "--no-ff",
    "-m",
    "Merge pull request #1 from someone/fast/fix/1-watch",
    "fix/1-watch",
  );

  const home = join(dir, "loops");
  const known = join(dir, "known.json");
  const slow = { file: "scripts/ci/slow.test.ts", why: "are slow" };
  writeFileSync(known, JSON.stringify({ equivalents: [], tests: [slow], slow: [], audits: [] }));
  // In place of gh, so the test never reaches GitHub.
  const gh = join(dir, "gh.mjs");
  writeFileSync(
    gh,
    `import child from "node:child_process";
    import files from "node:fs/promises";
    import { syncBuiltinESMExports } from "node:module";
    const { rm } = files;
    if (process.env.STUCK) files.rm = async (path, options) => {
      if (options.recursive) throw new Error("EBUSY");
      return rm(path, options);
    };
    const real = child.execFile;
    child.execFile = (command, args, options, done) => {
      if (command !== "gh") return real(command, args, options, done);
      const path = args.find((arg) => arg.startsWith("repos/"));
      const id = /runs\\/(\\d+)\\/jobs/.exec(path)?.[1];
      const conclusion = id === "1" ? "failure" : "success";
      const answer = id === undefined
        ? ${JSON.stringify(RUNS)}
        : [{ id: 9, name: "Mobile", run_attempt: 1, conclusion, steps: [{ name: "Build", conclusion }] }];
      done(null, { stdout: answer.map((line) => JSON.stringify(line)).join("\\n") });
    };
    syncBuiltinESMExports();`,
  );
  const runWith = (env: Readonly<Record<string, string>>, ...args: string[]): Report => {
    const { stdout, stderr } = spawnSync(
      process.execPath,
      [
        `--import=${pathToFileURL(gh).href}`,
        measure,
        "--root",
        root,
        "--known",
        known,
        "--no-gentle",
        ...args,
      ],
      {
        encoding: "utf8",
        windowsHide: true,
        env: { ...environment, TEMP: temp, TMP: temp, TMPDIR: temp, WAVE_LOOPS_DIR: home, ...env },
      },
    );
    assert.notEqual(stdout, "", stderr);
    return parseReport(JSON.parse(stdout));
  };
  const run = (...args: string[]): Report => runWith({}, ...args);
  return { root, temp, home, known, git, write, run, runWith };
};

const itemOf = ({ items }: Report, name: string) => items.find((item) => item.name === name);
const missedIn = ({ notes }: Report): string[] =>
  notes.filter((note) => note.startsWith("Missed: ")).map((note) => note.slice(8));

test("a round says which bugs the tests catch, and leaves nothing behind", (t) => {
  const { root, temp, git, run } = setUp(t);
  const abandoned = join(temp, "wave-ci-quality-999999999-x");
  mkdirSync(abandoned);
  const report = run("--seed", "1", "--jobs", "2");

  assert.equal(report.failed, null);
  assert.deepEqual(report.versions, [git("rev-parse", "HEAD").trim()]);
  const min = "export const min = (a: number, b: number) => (a < b ? a : b);";
  const inMin = (kind: string, after: string): string =>
    `packages/core/src/min.ts:1, ${kind}: ${min} → ${min.replace("a < b", after)}`;
  assert.deepEqual(
    new Set(missedIn(report)),
    new Set([
      "packages/core/src/max.ts:1, off by one: export const max = (a: number, b: number) => (a > b ? a : b); → export const max = (a: number, b: number) => (a >= b ? a : b);",
      inMin("flipped comparison", "a >= b"),
      inMin("off by one", "a <= b"),
      inMin("swapped branch", "!(a < b)"),
      "scripts/ci/alone.ts:1, wrong constant: export const alone = true; → export const alone = false; (no test reaches the file)",
    ]),
  );

  // Two of three script files have a result: the broken test couldn't tell. The slow one's file is
  // in a place of its own.
  const scripts = itemOf(report, "scripts");
  assert.ok(scripts?.value === 50 && scripts.samples === 2);
  assert.equal(scripts.share, 2 / 3);
  assert.ok(
    report.notes.includes(
      "Bugs not counted: 1 × scripts/ci/broken.test.ts then failed without the bug too",
    ),
  );
  assert.equal(itemOf(report, "apps/watch")?.value, null);
  assert.deepEqual(report.metrics, {
    bugsTried: 8,
    bugsCaught: 3,
    falseFailures: 1,
    ciMinutes: 7,
  });
  assert.ok(report.notes.includes("Failed, then passed: 1 × CI › Mobile › Build"));

  assert.equal(git("status", "--porcelain"), "");
  assert.equal(existsSync(abandoned), false);
  assert.deepEqual(
    readdirSync(temp).filter((name) => name.startsWith("wave-ci-quality-")),
    [],
  );
  assert.equal(
    readFileSync(join(root, "packages/core/src/max.ts"), "utf8"),
    FILES["packages/core/src/max.ts"],
  );
});

test("the same commit and seed give the same result", (t) => {
  const { home, run } = setUp(t);
  const result = () => {
    rmSync(home, { recursive: true, force: true });
    const { items, notes } = run("--seed", "7", "--files", "3");
    return [items.map((item) => ({ ...item, measuredAt: "" })), missedIn({ notes } as Report)];
  };
  assert.deepEqual(result(), result());
});

test("a round out of time says what it left, and a bug that changes nothing isn't tried", (t) => {
  const { known, run } = setUp(t);
  const late = run("--minutes", "0");
  assert.equal(late.metrics["bugsTried"], 0);
  assert.ok(late.notes.includes("No time for 5 of the files picked"), late.notes.join("\n"));

  const line = "export const alone = true;";
  const entry = {
    file: "scripts/ci/alone.ts",
    kind: "wrong constant",
    before: line,
    after: line.replace("true", "false"),
    why: "Invented",
  };
  const gone = { ...entry, before: "export const old = true;" };
  writeFileSync(
    known,
    JSON.stringify({ equivalents: [entry, gone], tests: [], slow: [], audits: [] }),
  );
  const report = run("--files", "10", "--seed", "2");
  assert.ok(!missedIn(report).some((missed) => missed.includes("alone.ts")));
  assert.ok(report.notes.includes("1 known bugs that change nothing weren't tried"));
  assert.ok(
    report.notes.includes(
      "known.json no longer matches: scripts/ci/alone.ts: export const old = true;",
    ),
  );
});

test("a round leaves alone the repository a git hook points to", (t) => {
  const other = setUp(t);
  const { git, runWith } = setUp(t);
  other.git("remote", "add", "origin", "https://example.invalid/x.git");
  git("commit", "-q", "--allow-empty", "-m", "Differ");
  const env = { GIT_DIR: join(other.root, ".git"), GIT_WORK_TREE: other.root };
  const report = runWith(env, "--files", "1");
  assert.deepEqual([report.failed, report.versions], [null, [git("rev-parse", "HEAD").trim()]]);
  assert.equal(other.git("symbolic-ref", "HEAD").trim(), "refs/heads/main");
  assert.equal(other.git("remote").trim(), "origin");
  assert.equal(other.git("status", "--porcelain"), "");
});

test("a copy that can't be deleted leaves the report whole and is named in it", (t) => {
  const { temp, runWith } = setUp(t);
  const report = runWith({ STUCK: "1" });
  assert.equal(report.failed, null);
  assert.equal(report.metrics["bugsTried"], 8);
  const [left = ""] = readdirSync(temp).filter((name) => name.startsWith("wave-ci-quality-"));
  assert.ok(report.notes.some((note) => note.includes(left) && note.includes("EBUSY")));
});

test("what one bug leaves in the copy doesn't reach the next", (t) => {
  const { "package.json": manifest } = FILES;
  const { run } = setUp(t, {
    "package.json": manifest,
    "packages/core/src/index.ts": "",
    "scripts/ci/state.txt": "clean",
    "scripts/ci/messy.ts": "export const one = true;\nexport const two = true;\n",
    // It notices no bug, only what an earlier one left: a commit, an edit or a new file.
    "scripts/ci/messy.test.ts": `import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import test from "node:test";
import { one, two } from "./messy.ts";
test("messy", () => {
  assert.equal(readFileSync("scripts/ci/state.txt", "utf8"), "clean");
  assert.ok(!existsSync("new.txt"));
  if (one && two) return;
  writeFileSync("scripts/ci/state.txt", "committed");
  const git = (...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { windowsHide: true });
  git("commit", "-qam", "Left");
  writeFileSync("scripts/ci/state.txt", "edited");
  writeFileSync("new.txt", "");
});`,
  });
  const report = run("--jobs", "1");
  assert.deepEqual([report.metrics["bugsTried"], report.metrics["bugsCaught"]], [2, 0]);
});

test("a bug isn't counted when its failing test fails without it too", (t) => {
  const { "package.json": manifest } = FILES;
  const { run } = setUp(t, {
    "package.json": manifest,
    "packages/core/src/index.ts": "",
    "scripts/ci/flaky.ts": "export const one = true;\nexport const two = true;\n",
    // Passes only the first time, whatever the code does.
    "scripts/ci/flaky.test.ts": `import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import test from "node:test";
import "./flaky.ts";
test("flaky", () => mkdirSync(tmpdir() + "/ran"));`,
  });
  const report = run("--jobs", "2");
  assert.deepEqual([report.metrics["bugsTried"], report.metrics["bugsCaught"]], [1, 0]);
  assert.ok(
    report.notes.includes(
      "Bugs not counted: 1 × scripts/ci/flaky.test.ts then failed without the bug too",
    ),
    report.notes.join("\n"),
  );
});

test("an equivalents entry that matches several bugs is reported", (t) => {
  const { "package.json": manifest } = FILES;
  const line = "if (process.argv[2]) console.log(1);";
  const { known, run } = setUp(t, {
    "package.json": manifest,
    "packages/core/src/index.ts": "",
    "scripts/ci/twice.ts": `${line}\n${line}\n`,
  });
  const entry = {
    file: "scripts/ci/twice.ts",
    kind: "removed condition",
    before: line,
    after: "if (true) console.log(1);",
    why: "Invented",
  };
  writeFileSync(known, JSON.stringify({ equivalents: [entry], tests: [], slow: [], audits: [] }));
  assert.ok(run().notes.includes(`known.json matches 2 bugs: scripts/ci/twice.ts: ${line}`));
});

const seen = ({ notes }: Report): string =>
  notes.find((note) => note.startsWith("Files with a result")) ?? "";

test("a one-file round can pick only a test that fails even without the bug", (t) => {
  const { run } = setUp(t);
  const report = run("--files", "1", "--seed", "2027-01-01");
  assert.match(seen(report), /: 0 of 5, 0 measured tonight/);
  assert.ok(
    report.notes.includes(
      "Bugs not counted: 1 × scripts/ci/broken.test.ts then failed without the bug too",
    ),
  );
});

test("a round keeps each result until its file or a test that decided it changes", (t) => {
  const { home, git, write, run } = setUp(t);
  const commit = (file: string, text: string): void => {
    write(file, text);
    git("add", ".");
    git("commit", "-qm", "Change");
  };
  const first = run();
  assert.match(seen(first), /^Files with a result: 4 of 5, 4 measured tonight; 0 kept/);
  const second = run("--seed", "another");
  assert.match(seen(second), /: 4 of 5, 0 measured tonight; 0 kept/);
  assert.deepEqual(missedIn(second), missedIn(first));

  // A new test meets only what the others missed; what they caught stays caught.
  commit(
    "packages/core/src/more.test.ts",
    `import assert from "node:assert/strict";
import test from "node:test";
import { min } from "./index.ts";
test("min", () => assert.deepEqual([min(1, 2), min(2, 1)], [1, 1]));`,
  );
  const third = run();
  assert.match(seen(third), /: 4 of 5, 0 measured tonight; 0 kept/);
  assert.equal(itemOf(third, "core")?.name && missedIn(third).length, 3);
  assert.ok(missedIn(third).some((one) => one.includes("min.ts:1, off by one")));

  // Without it the bugs it caught are tried again, and a changed file starts over.
  git("rm", "-q", "packages/core/src/more.test.ts");
  commit(
    "packages/core/src/max.ts",
    "export const max = (a: number, b: number) => (b < a ? a : b);\n",
  );
  const fourth = run();
  assert.match(seen(fourth), /: 4 of 5, 1 measured tonight; 1 kept/);
  assert.equal(missedIn(fourth).length, 5);

  // Bugs made or judged another way, or too long ago, say nothing.
  // Seed 1 picks tool.ts, whose test can tell whether the bug is there.
  const measureOne = () => seen(run("--files", "1", "--seed", "1"));
  const kept = join(home, "ci-quality", "results.jsonl");
  const lines = readFileSync(kept, "utf8");
  writeFileSync(kept, lines.replace(/"maker":"\w+"/g, '"maker":"other"'));
  assert.match(measureOne(), /, 1 measured tonight/);
  // They still count for the branch that judges that way.
  const others = readFileSync(kept, "utf8").match(/"maker":"other"/g);
  assert.equal(others?.length, 4);
  writeFileSync(kept, lines.replace(/"at":"[^"]+"/g, '"at":"2026-01-01T00:00:00Z"'));
  assert.match(measureOne(), /, 1 measured tonight/);
});

test("a new test that can't tell leaves a missed bug missed", (t) => {
  const { "package.json": manifest } = FILES;
  const { git, write, run } = setUp(t, {
    "package.json": manifest,
    "packages/core/src/index.ts": "",
    "scripts/ci/one.ts": "export const one = true;\nexport const two = () => one && one;\n",
    "scripts/ci/one.test.ts": 'import "./one.ts";',
  });
  const missed = missedIn(run());
  assert.ok(missed.length > 0);
  write("scripts/ci/broken.test.ts", 'import "./one.ts";\nthrow new Error("not here");');
  git("add", ".");
  git("commit", "-qm", "Add a broken test");
  for (const report of [run(), run()]) {
    assert.deepEqual(missedIn(report), missed);
    assert.ok(report.notes.some((note) => note.includes("broken.test.ts then failed")));
  }
});

test("a file many tests reach is tried with those that run the changed code", (t) => {
  const { "package.json": manifest } = FILES;
  const importing = (body: string): string => `import assert from "node:assert/strict";
import test from "node:test";
import { run, unused } from "./two.ts";
test("two", () => ${body});`;
  const { run } = setUp(t, {
    "package.json": manifest,
    "scripts/ci/two.ts":
      "export const run = (n: number) => n > 0;\nexport const unused = (n: number) => n < 0;\n",
    ...Object.fromEntries(
      ["a", "b", "c", "d"].map((name) => [
        `scripts/ci/${name}.test.ts`,
        importing("assert.ok(unused)"),
      ]),
    ),
    "scripts/ci/e.test.ts": importing("assert.deepEqual([run(1), run(0)], [true, false])"),
  });
  const report = run();
  assert.deepEqual([report.metrics["bugsTried"], report.metrics["bugsCaught"]], [4, 2]);
  assert.ok(missedIn(report).every((missed) => missed.startsWith("scripts/ci/two.ts:2,")));
});

test("an app's tests find its installed packages, and the copy's own workspace packages", (t) => {
  const { root, run } = setUp(t, {
    ...FILES,
    ".gitignore": "node_modules\n",
    "packages/core/package.json": JSON.stringify({
      name: "@wave/core",
      type: "module",
      exports: "./src/index.ts",
      scripts: { test: "node --test --test-isolation=none" },
    }),
    "apps/watch/package.json": '{ "type": "module", "scripts": { "test": "node --test" } }',
    "apps/watch/src/label.ts": `import { max } from "@wave/core";
import { createRequire } from "node:module";
const { unit } = createRequire(import.meta.url)("unit");
export const label = (a: number, b: number) => (a > 0 ? max(a, b) + unit : "");
export const core = import.meta.resolve("@wave/core");`,
    "apps/watch/src/label.test.ts": `import assert from "node:assert/strict";
import test from "node:test";
import { core, label } from "./label.ts";
test("label", () => {
  assert.deepEqual([label(1, 2), label(0, 2)], ["2 s", ""]);
  assert.equal(core, new URL("../../../packages/core/src/index.ts", import.meta.url).href);
});`,
  });
  const packages = join(root, "apps", "watch", "node_modules");
  mkdirSync(join(packages, "unit"), { recursive: true });
  writeFileSync(join(packages, "unit", "index.js"), 'exports.unit = " s";');
  mkdirSync(join(packages, "@wave"));
  symlinkSync(join(root, "packages", "core"), join(packages, "@wave", "core"), "junction");
  const report = run();
  const watch = itemOf(report, "apps/watch");
  assert.ok(watch?.value === 100 && watch.samples === 4, report.notes.join("\n"));
});

test("the loop's definition is valid", () => {
  const file = new URL("./definition.json", import.meta.url);
  assert.equal(parseDefinition(JSON.parse(readFileSync(file, "utf8"))).name, "ci-quality");
});
