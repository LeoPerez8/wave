import assert from "node:assert/strict";
import { test } from "node:test";

import {
  historyDayHandoff,
  pinnedHistoryDay,
  suppressHistoryDayHeading,
} from "./historyDayHandoff.ts";

test("the visible history heading hands off to the prior day header at midnight", () => {
  const today = { kind: "day", key: "day:2026-12-30", title: "Today, 30 Dec." } as const;
  const lateToday = { kind: "play", key: "play:9", dayKey: today.key } as const;
  const yesterday = { kind: "day", key: "day:2026-12-29", title: "Yesterday, 29 Dec." } as const;
  const earlyYesterday = { kind: "play", key: "play:8", dayKey: yesterday.key } as const;

  assert.equal(historyDayHandoff(lateToday), today.key);
  assert.equal(historyDayHandoff(earlyYesterday), yesterday.key);
  assert.equal(historyDayHandoff(yesterday), yesterday.key);
});

test("a pinned day resolves its current complete label by stable day key", () => {
  const december = { kind: "day", key: "day:2026-12-01", title: "1 · 48 min" } as const;
  const november = { kind: "day", key: "day:2026-11-01", title: "1" } as const;

  assert.deepEqual(pinnedHistoryDay([december, november], december.key, false), december);
  assert.equal(pinnedHistoryDay([december, november], november.key, false)?.title, "1");
  assert.equal(pinnedHistoryDay([november], december.key, false), undefined);
});

test("search keeps matching day rows visible and never pins a heading", () => {
  const day = { kind: "day", key: "day:2026-12-30", title: "Today · 1 hr" } as const;
  assert.equal(pinnedHistoryDay([day], day.key, true), undefined);
  assert.equal(suppressHistoryDayHeading(day, undefined), false);
  assert.equal(suppressHistoryDayHeading(day, "day:2026-12-29"), false);
  assert.equal(suppressHistoryDayHeading(day, day.key), true);
});
