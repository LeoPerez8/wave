import assert from "node:assert/strict";
import { test } from "node:test";

import { nextEntryPulse } from "./entryPulse.ts";

test("a queue entry that arrives while playing pulses when scrubber layout becomes ready", () => {
  const waiting = nextEntryPulse(
    { entryKey: "first", pending: false, playing: true },
    "next",
    true,
    false,
    false,
  );
  assert.deepEqual(waiting, {
    state: { entryKey: "next", pending: true, playing: true },
    start: false,
  });
  assert.deepEqual(nextEntryPulse(waiting.state, "next", true, true, false), {
    state: { entryKey: "next", pending: false, playing: true },
    start: true,
  });
});

test("mounting on a playing entry does not pulse, while play starts one after readiness", () => {
  assert.deepEqual(
    nextEntryPulse(
      { entryKey: "current", pending: false, playing: true },
      "current",
      true,
      true,
      false,
    ),
    {
      state: { entryKey: "current", pending: false, playing: true },
      start: false,
    },
  );
  const waiting = nextEntryPulse(
    { entryKey: "current", pending: false, playing: false },
    "current",
    true,
    false,
    false,
  );
  assert.deepEqual(waiting, {
    state: { entryKey: "current", pending: true, playing: true },
    start: false,
  });
  assert.deepEqual(nextEntryPulse(waiting.state, "current", true, true, false), {
    state: { entryKey: "current", pending: false, playing: true },
    start: true,
  });
});

test("a simultaneous entry change and play starts one pulse", () => {
  assert.deepEqual(
    nextEntryPulse({ entryKey: "old", pending: false, playing: false }, "new", true, true, false),
    { state: { entryKey: "new", pending: false, playing: true }, start: true },
  );
});

test("pause clears a pending pulse", () => {
  const waiting = nextEntryPulse(
    { entryKey: "first", pending: false, playing: true },
    "next",
    true,
    false,
    false,
  );
  assert.deepEqual(nextEntryPulse(waiting.state, "next", false, true, false), {
    state: { entryKey: "next", pending: false, playing: false },
    start: false,
  });
});

test("a pending entry is discarded when reduce motion is enabled", () => {
  const waiting = nextEntryPulse(
    { entryKey: "first", pending: false, playing: true },
    "next",
    true,
    false,
    false,
  );
  assert.deepEqual(nextEntryPulse(waiting.state, "next", true, true, true), {
    state: { entryKey: "next", pending: false, playing: true },
    start: false,
  });
});
