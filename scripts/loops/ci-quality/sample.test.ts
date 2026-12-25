import assert from "node:assert/strict";
import test from "node:test";
import { findBugs } from "./bugs.ts";
import { sampleBugs, testsReaching } from "./sample.ts";

const bugs = ["a.ts", "b.ts", "c.ts"].flatMap((file) =>
  findBugs(file, "x = a < b; y = a && b; z = a ?? b; w = n - 1;"),
);

test("the same seed gives the same bugs, another seed gives others", () => {
  assert.deepEqual(sampleBugs(bugs, 6, "1"), sampleBugs(bugs.toReversed(), 6, "1"));
  assert.notDeepEqual(sampleBugs(bugs, 6, "1"), sampleBugs(bugs, 6, "2"));
});

test("a sample spreads over the files and the kinds, and never repeats a bug", () => {
  const sample = sampleBugs(bugs, 5, "1");
  assert.equal(new Set(sample.slice(0, 3).map(({ file }) => file)).size, 3);
  assert.equal(new Set(sample.map(({ kind }) => kind)).size, 5);
  assert.equal(new Set(sampleBugs(bugs, 1000, "1")).size, bugs.length);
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
  const reaching = testsReaching(files, tests, "src/index.ts");
  assert.deepEqual(reaching("src/a.ts"), {
    direct: ["src/all.test.ts", "src/own.test.ts"],
    others: ["src/far.test.ts"],
  });
  assert.deepEqual(reaching("src/d.ts").direct, ["src/all.test.ts", "src/far.test.ts"]);
  assert.deepEqual(reaching("src/tool.ts"), { direct: [], others: ["src/shell.test.ts"] });
});
