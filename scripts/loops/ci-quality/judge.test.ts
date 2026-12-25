import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { findBugs } from "./bugs.ts";
import type { Ran } from "./copies.ts";
import { makeJudge } from "./judge.ts";

const SOURCE = "x = a && b;";
const [bug] = findBugs("a.ts", SOURCE);

/** Judges the bug with tests that end as [results] say, in turn. */
const judged = async (
  t: TestContext,
  results: readonly Ran["result"][],
  tests: readonly string[] = ["a.test.ts"],
  slow: ReadonlyMap<string, number> = new Map(),
) => {
  const copy = mkdtempSync(join(tmpdir(), "wave-judge-"));
  t.after(() => rmSync(copy, { recursive: true, force: true }));
  const ran: string[] = [];
  const left = [...results];
  const copies = {
    dirs: [copy],
    restore: async () => {
      writeFileSync(join(copy, "a.ts"), SOURCE);
      return true;
    },
    run: async (_copy: string, _dir: string, files: readonly string[]) => {
      ran.push(...files);
      const result = left.shift() ?? "passed";
      return {
        result,
        failed: result === "failed" ? files : [],
        cpuSeconds: 0,
        said: "",
        passed: [],
        trace: "",
      };
    },
    remove: async () => null,
  };
  const suite = {
    dir: ".",
    oneProcess: false,
    tests: new Set(tests),
    files: new Map(),
    code: [],
    reaching: () => ({ direct: [], others: [] }),
  };
  const judge = makeJudge(copies, Date.now() + 3_600_000, { slow });
  return { verdict: await judge(copy, suite, bug!, { direct: tests, others: [] }), ran };
};

test("a bug is caught only by a test that fails with it, twice, and passes without it", async (t) => {
  const is = async (...results: Ran["result"][]) => (await judged(t, results)).verdict.is;
  assert.equal(await is("failed", "passed", "failed"), "caught");
  assert.equal(await is("passed"), "missed");
  assert.equal(await is("failed", "failed"), "uncounted");
  // A busy PC made it fail once, or kept it from ending.
  assert.equal(await is("failed", "passed", "passed"), "uncounted");
  assert.equal(await is("stopped"), "uncounted");
  assert.equal(await is("failed", "passed", "stopped"), "uncounted");
  assert.equal(await is("failed", "stopped"), "uncounted");
});

test("a test that can't tell doesn't keep the next one from catching the bug", async (t) => {
  const tests = ["flaky.test.ts", "a.test.ts"];
  const { verdict } = await judged(t, ["failed", "failed", "failed", "passed", "failed"], tests);
  assert.deepEqual(verdict, { is: "caught", by: ["a.test.ts"] });
  assert.equal((await judged(t, ["failed", "failed", "passed"], tests)).verdict.is, "uncounted");
});

test("slow tests run last, and not at all when another one catches the bug", async (t) => {
  const tests = ["slow.test.ts", "a.test.ts"];
  const slow = new Map([["slow.test.ts", 60]]);
  assert.deepEqual((await judged(t, [], tests, slow)).ran, ["a.test.ts", "slow.test.ts"]);
  const caught = await judged(t, ["failed", "passed", "failed"], tests, slow);
  assert.deepEqual(caught.verdict, { is: "caught", by: ["a.test.ts"] });
  assert.ok(!caught.ran.includes("slow.test.ts"));
});
