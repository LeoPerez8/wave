import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  desktopQueueCapture,
  desktopSampledSeeds,
  sampledCaptureRun,
} from "./queueCaptureStore.ts";

test("sampled sessions run only with capture on and a cohort named, one by default", () => {
  assert.equal(sampledCaptureRun({ WAVE_QUEUE_CAPTURE_SAMPLE: "evaluation" }), null);
  assert.deepEqual(
    sampledCaptureRun({ WAVE_QUEUE_CAPTURE: "1", WAVE_QUEUE_CAPTURE_SAMPLE: "evaluation" }),
    { cohort: "evaluation", count: 1 },
  );
  assert.deepEqual(
    sampledCaptureRun({ WAVE_QUEUE_CAPTURE: "1", WAVE_QUEUE_CAPTURE_SAMPLE: "development:5" }),
    { cohort: "development", count: 5 },
  );
  assert.equal(
    sampledCaptureRun({ WAVE_QUEUE_CAPTURE: "1", WAVE_QUEUE_CAPTURE_SAMPLE: "x" }),
    null,
  );
  assert.equal(sampledCaptureRun({ WAVE_QUEUE_CAPTURE: "1" }), null);
});

test("seeds sampled before, in either cohort, are read back from the local captures", () => {
  const userData = mkdtempSync(join(tmpdir(), "wave-capture-"));
  try {
    assert.deepEqual(desktopSampledSeeds(userData), new Set());
    mkdirSync(join(userData, "queue-captures"));
    const row = (kind: string, seed: string) =>
      JSON.stringify({
        version: 1,
        kind,
        phase: "firstPlay",
        sessionId: seed,
        capturedAt: 1,
        seed: { id: seed, title: seed, artists: [] },
        candidates: [],
        accepted: [seed],
        tailComplete: true,
      });
    writeFileSync(
      join(userData, "queue-captures", "sessions.jsonl"),
      [
        row("sampled-library-seed", "7"),
        row("ordinary", "8"),
        row("sampled-library-seed", "9"),
      ].join("\n"),
    );
    writeFileSync(
      join(userData, "queue-captures", "development.jsonl"),
      row("sampled-library-seed", "11"),
    );
    assert.deepEqual(desktopSampledSeeds(userData), new Set(["7", "9", "11"]));
  } finally {
    rmSync(userData, { recursive: true, force: true });
  }
});

test("captures stay off unless opted in, and land only in one removable file under user data", () => {
  const userData = mkdtempSync(join(tmpdir(), "wave-capture-"));
  const before = process.env["WAVE_QUEUE_CAPTURE"];
  const row = {
    version: 1 as const,
    kind: "sampled-library-seed" as const,
    cohort: "evaluation" as const,
    phase: "firstPlay" as const,
    sessionId: "s",
    capturedAt: 1,
    elapsedMs: 5,
    seed: { id: "4", title: "Four", artists: [] },
    session: {},
    settings: {},
    candidates: [],
    accepted: ["4"],
    playableTail: "4",
    tailComplete: true,
  };
  try {
    delete process.env["WAVE_QUEUE_CAPTURE"];
    desktopQueueCapture(userData)(row);
    assert.deepEqual(readdirSync(userData), []);
    process.env["WAVE_QUEUE_CAPTURE"] = "1";
    desktopQueueCapture(userData)(row);
    assert.deepEqual(readdirSync(join(userData, "queue-captures")), ["sessions.jsonl"]);
    assert.deepEqual(desktopSampledSeeds(userData), new Set(["4"]));
    rmSync(join(userData, "queue-captures"), { recursive: true });
    assert.equal(existsSync(join(userData, "queue-captures")), false);
    assert.deepEqual(desktopSampledSeeds(userData), new Set());
  } finally {
    if (before === undefined) delete process.env["WAVE_QUEUE_CAPTURE"];
    else process.env["WAVE_QUEUE_CAPTURE"] = before;
    rmSync(userData, { recursive: true, force: true });
  }
});
