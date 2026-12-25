import assert from "node:assert/strict";
import test from "node:test";
import { parseReport } from "../format.ts";
import { findBugs } from "./bugs.ts";
import { buildReport, inventoryOf, type Findings } from "./report.ts";

const reportOf = (findings: Partial<Findings> = {}) =>
  parseReport(
    buildReport({
      commit: "a",
      seed: "1",
      possible: new Map(),
      results: [],
      before: [],
      measured: 0,
      outdated: 0,
      uncounted: [],
      escaped: new Map(),
      falseFailures: null,
      ciMinutes: null,
      notes: [],
      ...findings,
    }),
  );

test("false failures are a metric only when every commit was read", () => {
  const names = ["CI › Mobile"];
  assert.equal(reportOf({ falseFailures: { names, unread: 0 } }).metrics["falseFailures"], 1);
  const partly = reportOf({ falseFailures: { names, unread: 2 } });
  assert.ok(!("falseFailures" in partly.metrics));
  assert.ok(partly.notes.includes("Failed, then passed: 1 × CI › Mobile"));
  assert.ok(partly.notes.includes("2 commits that failed and then passed weren't read"));
});

/** [count] files of Core with a bug each, the first [caught] of them caught. */
const inCore = (count: number, caught: number, fixes = (_: number) => 0) => {
  const files = Array.from({ length: count }, (_, i) => {
    const file = `packages/core/src/f${String(i).padStart(3, "0")}.ts`;
    return { file, bug: findBugs(file, "x = a && b;")[0]! };
  });
  const results = files.map(({ file, bug }, i) => ({
    file,
    place: "core",
    at: `2026-01-0${(i % 3) + 1}T00:00:00Z`,
    tests: 1,
    fixes: fixes(i),
    bugs: [{ bug, by: i < caught ? ["a.test.ts"] : null }],
  }));
  return { possible: new Map([["core", files.map(({ bug }) => bug)]]), results };
};

test("missed bugs are listed in one order, those in the files the most fixes changed first", () => {
  const { possible, results } = inCore(3, 0, (i) => (i === 1 ? 5 : 0));
  const casesOf = (order: typeof results) => {
    const [item] = reportOf({ possible, results: order }).items;
    return item?.value === null ? null : item?.cases?.map(({ idea }) => idea.split(",")[0]);
  };
  const names = [1, 0, 2].map((i) => `packages/core/src/f00${i}.ts`);
  assert.deepEqual(casesOf(results), names);
  assert.deepEqual(casesOf(results.toReversed()), names);
});

test("only files with a result count as covered, and the oldest dates them", () => {
  const { possible, results } = inCore(60, 45);
  const escaped = new Map([
    ["core", 30],
    ["Android native code", 10],
  ]);
  const part = { possible, results: results.slice(0, 30), escaped, before: ["core"] };
  const report = reportOf({ ...part, measured: 29 });
  const item = report.items.find(({ name }) => name === "core: removed condition");
  assert.ok(item?.value === 100 && item.share === 0.5 && item.samples === 30);
  assert.equal(item.measuredAt, "2026-01-01T00:00:00Z");
  assert.match(item.later ?? "", /later night/);
  // 30 of 60 files of a place with 30 of the 40 fixes, from one file before tonight.
  for (const note of [
    "Places with a result, weighted by fixes: 1.3% before, 37.5% now, 75% at most",
    "Files left: 30. Nights left at this pace: about 2",
  ])
    assert.ok(report.notes.includes(note), report.notes.join("\n"));
  // A night that measured nothing new needs somebody to look, so the gap takes a round again.
  assert.equal(reportOf(part).items[0]?.later, null);
});

test("the inventory splits a place by kind of bug only when it is large, and says what can't be measured", () => {
  const { possible } = inCore(60, 0);
  const small = findBugs("apps/sync/src/a.ts", "x = a && b;");
  const items = inventoryOf({
    possible: new Map([...possible, ["apps/sync", small]]),
    escaped: new Map([
      ["core", 30],
      ["apps/sync", 4],
      ["shell scripts", 7],
    ]),
  });
  assert.equal(items.find(({ name }) => name === "core: removed condition")?.weight, 30);
  assert.deepEqual(
    items.find(({ name }) => name === "apps/sync"),
    { name: "apps/sync", weight: 4, justified: null, minSamples: 1 },
  );
  assert.match(items.find(({ name }) => name === "shell scripts")?.justified ?? "", /TypeScript/);
});
