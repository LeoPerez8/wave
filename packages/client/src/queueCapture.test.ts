import assert from "node:assert/strict";
import test from "node:test";
import { queueCaptureCompleteness, recordQueueCapture, type QueueCapture } from "./queueCapture.ts";

const capture: QueueCapture = {
  version: 1,
  kind: "ordinary",
  phase: "append",
  sessionId: "session-a",
  capturedAt: 123,
  elapsedMs: 80,
  seed: { id: "seed", title: "Seed", artists: ["Artist"] },
  session: { batches: 0 },
  settings: { faithfulness: 2, popularity: 1 },
  candidates: [
    {
      trackId: "track-a",
      recordingId: "local-a",
      rank: 0,
      score: 0.9,
      pool: "seed",
      priority: 1,
      features: { energy: 0.5, valence: null },
      snapshot: { trackId: "track-a", score: 0.9 },
    },
  ],
  accepted: ["track-a"],
  playableTail: "track-z",
  tailComplete: true,
};

test("queue captures are opt-in and are copied before storage", () => {
  let enabled = false;
  const rows: QueueCapture[] = [];
  const store = { enabled: () => enabled, append: (row: QueueCapture) => rows.push(row) };
  recordQueueCapture(store, capture);
  assert.equal(rows.length, 0);
  enabled = true;
  recordQueueCapture(store, capture);
  assert.deepEqual(rows, [capture]);
  assert.notEqual(rows[0], capture);
});

test("a capture without its actual playable tail is reported as partial", () => {
  assert.equal(queueCaptureCompleteness(capture), "complete");
  assert.equal(queueCaptureCompleteness({ ...capture, playableTail: null }), "partial");
  assert.equal(queueCaptureCompleteness({ ...capture, tailComplete: false }), "partial");
});
