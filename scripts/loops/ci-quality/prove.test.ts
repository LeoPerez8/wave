import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { type TestContext } from "node:test";

const MAX = "export const max = (a: number, b: number) => (a > b ? a : b);";
const IDEA = `scripts/ci/max.ts, flipped comparison: ${MAX} → ${MAX.replace("a > b", "a <= b")} [1]`;
const testOf = (name: string, body: string) => `test("${name}", () => ${body});\n`;
const HEAD = `import assert from "node:assert/strict";
import test from "node:test";
import { max } from "./max.ts";
`;
const WEAK = HEAD + testOf("runs", "void assert.ok(max(1, 1))");
const STRONG = testOf("the larger one", "assert.equal(max(1, 2), 2)");

/** Without what a git hook sets, which would lead git to the real repository. */
const env = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => !/^GIT_/i.test(name)),
);

/** An invented repository whose test misses the bug, on a branch with [changes] committed. */
const branchWith = (t: TestContext, changes: Readonly<Record<string, string>>) => {
  const root = mkdtempSync(join(tmpdir(), "wave-prove-"));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 10 }));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], {
      cwd: root,
      windowsHide: true,
      env,
    });
  const commit = (files: Readonly<Record<string, string>>): void => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
    git("add", ".");
    git("commit", "-qm", "Change");
  };
  git("init", "-q", "-b", "main");
  git("config", "core.autocrlf", "false");
  commit({
    "package.json": JSON.stringify({
      type: "module",
      scripts: { "test:scripts": 'node --test "scripts/ci/*.test.ts"' },
    }),
    "scripts/ci/max.ts": `${MAX}\n`,
    "scripts/ci/max.test.ts": WEAK,
  });
  git("checkout", "-qb", "tests");
  commit(changes);
  return (command: "check" | "prove", ...args: string[]) => {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [join(import.meta.dirname, `${command}.ts`), "--root", root, "--base", "main", ...args],
      { encoding: "utf8", windowsHide: true, env },
    );
    return { status, said: stdout + stderr };
  };
};

test("a test that catches the bug is proved, with what it said and without this machine's paths", (t) => {
  const run = branchWith(t, { "scripts/ci/max.test.ts": WEAK + STRONG });
  assert.deepEqual(run("check"), {
    status: 0,
    said: "Only adds tests, in scripts/ci/max.test.ts\n",
  });
  const { status, said } = run("prove", "--bug", IDEA);
  assert.equal(status, 0, said);
  for (const part of ["`scripts/ci/max.ts:1`, flipped", "the larger one", "1 !== 2", "CPU time"])
    assert.ok(said.includes(part), said);
  assert.ok(!said.includes(tmpdir()) && !said.includes("wave-ci-quality"), said);
});

test("a test that doesn't catch the bug, or that fails without it, isn't proved", (t) => {
  const proves = (added: string): string => {
    const run = branchWith(t, { "scripts/ci/max.test.ts": WEAK + added });
    const { status, said } = run("prove", "--bug", IDEA);
    assert.equal(status, 1, said);
    return said;
  };
  assert.match(proves(testOf("equal ones", "assert.equal(max(2, 2), 2)")), /doesn't fail with/);
  assert.match(proves(testOf("wrong", "assert.equal(max(1, 2), 1)")), /fails without the bug/);
});

test("a branch that does more than add tests is refused by both commands", (t) => {
  const run = branchWith(t, {
    "scripts/ci/max.ts": `${MAX}\nexport const min = 1;\n`,
    "scripts/ci/new.test.ts": HEAD + STRONG,
  });
  for (const command of ["check", "prove"] as const) {
    const { status, said } = run(command, ...(command === "prove" ? ["--bug", IDEA] : []));
    assert.equal(status, 1);
    assert.match(said, /scripts\/ci\/max\.ts: not a test file/);
  }
});
