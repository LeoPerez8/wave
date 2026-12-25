import assert from "node:assert/strict";
import test from "node:test";
import { parseReport } from "../format.ts";
import { findBugs } from "./bugs.ts";
import { buildReport, type Findings } from "./report.ts";

const reportOf = (findings: Partial<Findings> = {}) =>
  parseReport(
    buildReport({
      commit: "a",
      seed: "1",
      now: "2026-01-01T00:00:00Z",
      possible: { core: [], scripts: [] },
      tried: [],
      untried: 0,
      uncounted: [],
      leftOut: new Map(),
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

test("missed bugs are listed in one order, whichever was tried first", () => {
  const tried = findBugs("a.ts", "x = a < b;").map((bug) => {
    return { bug, area: "core", caught: false, tests: 1 } as const;
  });
  const missed = (order: typeof tried) =>
    reportOf({ possible: { core: tried.map(({ bug }) => bug), scripts: [] }, tried: order }).notes;
  assert.equal(tried.length, 2);
  assert.deepEqual(missed(tried), missed(tried.toReversed()));
});
