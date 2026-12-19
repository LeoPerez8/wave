import assert from "node:assert/strict";
import { test } from "node:test";
import { recoveredStreamDates } from "./index.ts";

test("spread only the missing plays over the recorded interval", () => {
  const counter = { firstPlayedAt: 100, lastPlayedAt: 301, plays: 4 };
  assert.deepEqual(recoveredStreamDates(counter, 1), [100, 201, 301]);
  assert.deepEqual(recoveredStreamDates(counter, 3), [301]);
  assert.deepEqual(recoveredStreamDates(counter, 5), []);
});
