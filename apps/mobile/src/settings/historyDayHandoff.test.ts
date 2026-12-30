import assert from "node:assert/strict";
import { test } from "node:test";

import { historyDayHandoff } from "./historyDayHandoff.ts";

test("the visible history heading hands off to the prior day header at midnight", () => {
  const today = { kind: "day", title: "Today, 30 Dec." } as const;
  const lateToday = { kind: "play", dayTitle: today.title } as const;
  const yesterday = { kind: "day", title: "Yesterday, 29 Dec." } as const;
  const earlyYesterday = { kind: "play", dayTitle: yesterday.title } as const;

  assert.equal(historyDayHandoff(lateToday), today.title);
  assert.equal(historyDayHandoff(earlyYesterday), yesterday.title);
  assert.equal(historyDayHandoff(yesterday), yesterday.title);
});
