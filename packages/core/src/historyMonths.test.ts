import assert from "node:assert/strict";
import { test } from "node:test";

import { historyMonthOf, historyMonthTitle, historyMonthsBetween } from "./index.ts";

const at = (year: number, month: number, day: number, hour = 12): number =>
  new Date(year, month - 1, day, hour).getTime();

test("months run on the phone's calendar, newest first, across a year's end", () => {
  assert.deepEqual(
    historyMonthsBetween(at(2025, 11, 30, 23), at(2026, 2, 1, 0)).map(({ start }) => start),
    [at(2026, 2, 1, 0), at(2026, 1, 1, 0), at(2025, 12, 1, 0), at(2025, 11, 1, 0)],
  );
  assert.equal(historyMonthsBetween(at(2026, 5, 3), at(2026, 5, 3)).length, 1);
});

test("a month holds its first moment, and the next month's first moment isn't in it", () => {
  const first = at(2026, 12, 1, 0);
  assert.deepEqual(historyMonthOf(first), { start: first, end: at(2027, 1, 1, 0) });
  assert.equal(historyMonthOf(first - 1).end, first);
});

test("a month is named with its year in both languages", () => {
  assert.equal(historyMonthTitle(at(2026, 12, 1, 0)), "December 2026");
  assert.equal(historyMonthTitle(at(2026, 3, 1, 0), "pt-BR"), "Março de 2026");
});
