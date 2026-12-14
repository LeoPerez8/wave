import assert from "node:assert/strict";
import { test } from "node:test";
import { assessInteractions, compareInteractions, type InteractionAttempt } from "./index.ts";

function samples(count: number, ms: number): InteractionAttempt[] {
  return Array.from({ length: count }, (_, id) => ({
    id: String(id),
    outcome: "presented",
    inputMs: 100,
    readyMs: 100 + ms,
    presentedMs: 100 + ms,
    clock: "native",
  }));
}

test("35 measured frames among 86 taps cannot pass as a fast run", () => {
  const result = assessInteractions([
    ...samples(35, 15),
    ...samples(86, 15)
      .slice(35)
      .map(({ id }) => ({ id, outcome: "missing" as const })),
  ]);
  assert.equal(result.eligible, 86);
  assert.equal(result.measured, 35);
  assert.equal(result.p90Ms, null);
  assert.equal(result.complete, false);
});

test("a frame before readiness, duplicate, proxy, or failed action cannot prove presentation", () => {
  const good = samples(100, 10);
  const last = {
    id: "99",
    outcome: "presented",
    inputMs: 1,
    readyMs: 20,
    presentedMs: 21,
    clock: "native",
  } as const;
  for (const bad of [
    { ...last, presentedMs: 19 },
    { ...last, id: "0" },
    { ...last, clock: "js" as const },
    { ...last, clock: "draw" as const },
    { ...last, outcome: "failed" as const },
  ]) {
    assert.equal(assessInteractions([...good.slice(0, 99), bad]).complete, false);
  }
  assert.equal(
    assessInteractions([
      ...good,
      { id: "100", outcome: "superseded" },
      { id: "101", outcome: "cancelled" },
    ]).complete,
    true,
  );
});

const check = (
  b: number,
  c: number,
  kind: "warm" | "first" | "launch" = "first",
  hz = 60,
  count = 1000,
) => compareInteractions(samples(count, b), samples(count, c), kind, hz).pass;
test("paired budgets apply the strictest limit and keep the launch clock separate", () => {
  assert.equal(check(250, 25), true);
  assert.equal(check(250, 26), false);
  assert.equal(check(90, 31), false);
  assert.equal(check(49, 50), false);
  assert.equal(check(600, 33, "warm"), true);
  assert.equal(check(600, 34, "warm"), false);
  assert.equal(check(600, 17, "warm", 120), false);
  assert.equal(check(600, 16, "warm", 120, 999), false);
  assert.equal(check(600, 300, "launch"), true);
  assert.equal(check(600, 301, "launch"), false);
});

test("the 99th percentile includes exactly the 990th warm attempt at the boundary", () => {
  const before = samples(1000, 180);
  const candidate = (tail: number) => [...samples(989, 15), ...samples(1000, tail).slice(989)];
  assert.equal(compareInteractions(before, candidate(50), "warm", 120).pass, true);
  assert.equal(compareInteractions(before, candidate(51), "warm", 120).pass, false);
  for (const hz of [0, -1, Infinity, NaN]) {
    assert.equal(compareInteractions(before, candidate(50), "warm", hz).pass, false);
  }
});
