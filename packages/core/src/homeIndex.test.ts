import assert from "node:assert/strict";
import { test } from "node:test";

import { discoverCoverPick, homeIndexJoins, homeIndexSection } from "./index.ts";

test("history sections are index rows, shelves of recommendations are not", () => {
  assert.equal(homeIndexSection("most-played-albums"), true);
  assert.equal(homeIndexSection("stats"), true);
  assert.equal(homeIndexSection("discover"), false);
  assert.equal(homeIndexSection("recently-played"), false);
});

test("consecutive index rows join; the first of a run and lines don't", () => {
  assert.deepEqual(
    homeIndexJoins(["discover", "recently-added", "most-played", null, "favorites", "stats"]),
    [false, false, true, false, false, true],
  );
});

test("the cover of the day stays put through a day and moves the next", () => {
  const today = discoverCoverPick(27, "2026-12-04");
  assert.equal(discoverCoverPick(27, "2026-12-04"), today);
  assert.ok(today >= 0 && today < 27);
  const week = ["05", "06", "07", "08", "09", "10", "11"].map((d) =>
    discoverCoverPick(27, `2026-12-${d}`),
  );
  assert.ok(week.some((pick) => pick !== today));
  assert.equal(discoverCoverPick(0, "2026-12-04"), -1);
});
