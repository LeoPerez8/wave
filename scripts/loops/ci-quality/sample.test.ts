import assert from "node:assert/strict";
import test from "node:test";
import { findBugs, KINDS, type Kind } from "./bugs.ts";
import { pickBugs, testsReaching } from "./sample.ts";

const bugs = findBugs("a.ts", "x = a < b; y = a && b; z = a ?? b; w = n - 1;");

test("the same seed gives the same bugs, another seed gives others", () => {
  assert.deepEqual(
    pickBugs(bugs, 3, "1", new Map()),
    pickBugs(bugs.toReversed(), 3, "1", new Map()),
  );
  const seeds = ["1", "2", "3", "4"].map((seed) =>
    JSON.stringify(pickBugs(bugs, 1, seed, new Map())),
  );
  assert.ok(new Set(seeds).size > 1);
});

test("the kinds with the fewest bugs so far come first, and none repeats", () => {
  const taken = new Map<Kind, number>(KINDS.map((kind) => [kind, 5]));
  taken.set("missing fallback", 0);
  const [first] = pickBugs(bugs, 1, "1", taken);
  assert.deepEqual([first?.kind, taken.get("missing fallback")], ["missing fallback", 1]);
  assert.equal(new Set(pickBugs(bugs, 1000, "1", new Map())).size, bugs.length);
});

test("a file's tests are those that import it, use its names or run it, directly or not", () => {
  const files = new Map([
    ["src/index.ts", 'export { a, b as c } from "./a.ts";\nexport { d } from "./d.ts";'],
    ["src/a.ts", ""],
    ["src/d.ts", 'import { a } from "./a.ts";'],
    ["src/tool.ts", ""],
    ["src/run.sh", "# not d.ts\nnode src/tool.ts"],
    ["src/own.test.ts", 'import { c } from "./index.ts";'],
    ["src/far.test.ts", 'import { d } from "./index.ts";'],
    ["src/all.test.ts", 'const core = await import("./index.ts");'],
    ["src/shell.test.ts", 'spawnSync("bash", ["run.sh"]);'],
  ]);
  const tests = new Set([...files.keys()].filter((file) => file.includes(".test.")));
  const reaching = testsReaching(files, tests, "src/");
  assert.deepEqual(reaching("src/a.ts"), {
    direct: ["src/all.test.ts", "src/own.test.ts"],
    others: ["src/far.test.ts"],
  });
  assert.deepEqual(reaching("src/d.ts").direct, ["src/all.test.ts", "src/far.test.ts"]);
  assert.deepEqual(reaching("src/tool.ts"), { direct: [], others: ["src/shell.test.ts"] });
});

test("an app's tests reach a file through @/, and a path tells files of one name apart", () => {
  const files = new Map([
    ["app/src/home/hooks.ts", ""],
    ["app/src/stats/hooks.ts", ""],
    ["app/src/home/types.ts", ""],
    ["app/src/home/Home.tsx", 'import { useHome } from "./hooks";'],
    ["app/src/a.test.ts", 'await load("@/home/Home");'],
    ["app/src/b.test.ts", 'const file = "stats/hooks.ts";'],
    ["app/src/c.test.ts", 'import type { Home } from "./home/types.ts";'],
  ]);
  const tests = new Set([...files.keys()].filter((file) => file.includes(".test.")));
  const reaching = testsReaching(files, tests, "app/src/");
  assert.deepEqual(reaching("app/src/home/hooks.ts"), {
    direct: [],
    others: ["app/src/a.test.ts"],
  });
  assert.deepEqual(reaching("app/src/stats/hooks.ts").direct, ["app/src/b.test.ts"]);
  assert.deepEqual(reaching("app/src/home/types.ts"), { direct: [], others: [] });
});
