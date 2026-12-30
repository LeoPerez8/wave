import assert from "node:assert/strict";
import { test } from "node:test";

import { nextEntryPulse } from "./entryPulse.ts";

test("a queue entry that arrives while playing pulses when scrubber layout becomes ready", () => {
  const waiting = nextEntryPulse({ entryKey: "first", pending: false }, "next", true, false, false);
  assert.deepEqual(waiting, { state: { entryKey: "next", pending: true }, start: false });
  assert.deepEqual(nextEntryPulse(waiting.state, "next", true, true, false), {
    state: { entryKey: "next", pending: false },
    start: true,
  });
});

test("mounting on a playing entry and loading a song while paused do not pulse", () => {
  assert.deepEqual(
    nextEntryPulse({ entryKey: "current", pending: false }, "current", true, true, false),
    {
      state: { entryKey: "current", pending: false },
      start: false,
    },
  );
  assert.deepEqual(nextEntryPulse({ entryKey: "old", pending: false }, "new", false, true, false), {
    state: { entryKey: "new", pending: false },
    start: false,
  });
});

test("a pending entry is discarded when reduce motion is enabled", () => {
  const waiting = nextEntryPulse({ entryKey: "first", pending: false }, "next", true, false, false);
  assert.deepEqual(nextEntryPulse(waiting.state, "next", true, true, true), {
    state: { entryKey: "next", pending: false },
    start: false,
  });
});
