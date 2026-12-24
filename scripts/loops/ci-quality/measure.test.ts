import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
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
  "packages/core/package.json": '{ "type": "module" }',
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

const setUp = (t: TestContext) => {
  const dir = mkdtempSync(join(tmpdir(), "wave-measure-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 10 }));
  const root = join(dir, "repo");
  const temp = join(dir, "temp");
  mkdirSync(temp);
  const write = (file: string, text: string): void => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  for (const [file, text] of Object.entries(FILES)) write(file, text);
  const git = (...args: string[]): string =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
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
    "Merge pull request #1 from someone/fix/1-watch",
    "fix/1-watch",
  );

  const known = join(dir, "known.json");
  const slow = { file: "scripts/ci/slow.test.ts", why: "is slow" };
  writeFileSync(known, JSON.stringify({ equivalents: [], tests: [slow] }));
  // In place of gh, so the test never reaches GitHub.
  const gh = join(dir, "gh.mjs");
  writeFileSync(
    gh,
    `import child from "node:child_process";
    import { syncBuiltinESMExports } from "node:module";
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
  const run = (...args: string[]): Report => {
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
        env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp },
      },
    );
    assert.notEqual(stdout, "", stderr);
    return parseReport(JSON.parse(stdout));
  };
  return { root, temp, known, git, run };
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
  assert.deepEqual(
    missedIn(report),
    [
      "packages/core/src/max.ts:1, off by one: export const max = (a: number, b: number) => (a > b ? a : b); → export const max = (a: number, b: number) => (a >= b ? a : b);",
      ...[">=", "<="].map(
        (sign) =>
          `packages/core/src/min.ts:1, ${sign === ">=" ? "flipped comparison" : "off by one"}: export const min = (a: number, b: number) => (a < b ? a : b); → export const min = (a: number, b: number) => (a ${sign} b ? a : b);`,
      ),
    ]
      .toSorted((a, b) => (a < b ? -1 : 1))
      .concat([
        "packages/core/src/min.ts:1, swapped branch: export const min = (a: number, b: number) => (a < b ? a : b); → export const min = (a: number, b: number) => (!(a < b) ? a : b);",
        "scripts/ci/alone.ts:1, wrong constant: export const alone = true; → export const alone = false; (no test reaches the file)",
      ])
      .toSorted((a, b) => missedIn(report).indexOf(a) - missedIn(report).indexOf(b)),
  );

  // Two of the four script files took a bug: the slow and the broken tests couldn't have told.
  const removed = itemOf(report, "scripts: removed condition");
  assert.ok(removed?.value === 100 && removed.samples === 1 && removed.share === 0.5);
  assert.equal(itemOf(report, "core: skipped step")?.value, null);
  assert.deepEqual(itemOf(report, "apps/watch"), { name: "apps/watch", weight: 1, value: null });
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
  const { run } = setUp(t);
  const result = () => {
    const { items, notes } = run("--seed", "7", "--core", "3", "--scripts", "2");
    return [items.map((item) => ({ ...item, measuredAt: "" })), missedIn({ notes } as Report)];
  };
  assert.deepEqual(result(), result());
});

test("a round out of time says what it left, and a bug that changes nothing isn't tried", (t) => {
  const { known, run } = setUp(t);
  const late = run("--minutes", "0");
  assert.equal(late.metrics["bugsTried"], 1);
  assert.ok(late.notes.includes("No time for 7 of the bugs picked"), late.notes.join("\n"));

  const line = "export const alone = true;";
  const entry = {
    file: "scripts/ci/alone.ts",
    kind: "wrong constant",
    before: line,
    after: line.replace("true", "false"),
    why: "Invented",
  };
  const gone = { ...entry, before: "export const old = true;" };
  writeFileSync(known, JSON.stringify({ equivalents: [entry, gone], tests: [] }));
  const report = run("--core", "1", "--scripts", "10");
  assert.ok(!missedIn(report).some((missed) => missed.includes("alone.ts")));
  assert.ok(report.notes.includes("1 known bugs that change nothing weren't tried"));
  assert.ok(
    report.notes.includes(
      "known.json no longer matches: scripts/ci/alone.ts: export const old = true;",
    ),
  );
});

test("the loop's definition is valid", () => {
  const file = new URL("./definition.json", import.meta.url);
  assert.equal(parseDefinition(JSON.parse(readFileSync(file, "utf8"))).name, "ci-quality");
});
