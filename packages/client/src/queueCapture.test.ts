import assert from "node:assert/strict";
import test from "node:test";
import {
  parseQueueCaptures,
  queueCaptureCompleteness,
  queueCaptureReport,
  recordQueueCapture,
  sampleCaptureSeed,
  type QueueCapture,
} from "./queueCapture.ts";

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

const features = (energy: number | null, acousticness: number | null, valence: number | null) => ({
  energy,
  acousticness,
  valence,
});

const candidate = (
  trackId: string,
  rowFeatures: Readonly<Record<string, number | null>> = {},
): QueueCapture["candidates"][number] => ({
  trackId,
  recordingId: trackId,
  rank: 0,
  score: 1,
  pool: "seed",
  priority: 0,
  features: rowFeatures,
  snapshot: { trackId },
});

/** A batch row of session [sessionId] whose Core session had [batches] batches before it. */
const batch = (
  sessionId: string,
  batches: number,
  accepted: readonly string[],
  tail: string | null,
  extra: Partial<QueueCapture> = {},
): QueueCapture => ({
  ...capture,
  phase: batches === 0 ? "start" : "append",
  sessionId,
  capturedAt: 1_000 + batches,
  session: { batches },
  candidates: accepted.map((id) => candidate(id)),
  accepted,
  playableTail: tail,
  tailComplete: tail !== null,
  ...extra,
});

const firstPlay = (sessionId: string, seed: string, elapsedMs: number): QueueCapture => ({
  ...capture,
  phase: "firstPlay",
  sessionId,
  capturedAt: 999,
  elapsedMs,
  seed: { id: seed, title: seed, artists: [] },
  candidates: [],
  accepted: [seed],
  playableTail: seed,
});

const same = (row: QueueCapture) => [...row.accepted];

test("phone exports (the key-value array) and desktop lines read alike; synthetic rows are refused", () => {
  const rows = [batch("a", 0, ["x"], "seed"), batch("a", 1, ["y"], "x")];
  const desktop = parseQueueCaptures(rows.map((row) => JSON.stringify(row)).join("\n"));
  const phone = parseQueueCaptures(JSON.stringify(rows));
  assert.deepEqual(desktop, { captures: rows, rejected: 0 });
  assert.deepEqual(phone, desktop);
  const fixture = { ...rows[0], synthetic: true };
  assert.deepEqual(parseQueueCaptures(JSON.stringify([fixture, { version: 2 }, rows[1]])), {
    captures: [rows[1]],
    rejected: 2,
  });
});

test("every recommended edge counts once: the seed's first transition, batch seams and within", () => {
  const report = queueCaptureReport(
    [
      firstPlay("a", "seed", 40),
      batch("a", 0, ["r1", "r2", "r3"], "seed"),
      batch("a", 1, ["r4", "r5"], "r3"),
    ],
    { replay: same },
  );
  const edges = report.cohorts.ordinary.edges;
  assert.equal(edges.total, 5);
  assert.equal(edges.first, 1);
  assert.equal(edges.seam, 1);
  assert.equal(edges.within, 3);
  assert.equal(edges.tailUnknown, 0);
  assert.deepEqual(report.sessions[0]!.edges, ["seed>r1", "r1>r2", "r2>r3", "r3>r4", "r4>r5"]);
});

test("a seam follows the actual playable tail after an edit, and an unknown tail stays partial", () => {
  const report = queueCaptureReport(
    [batch("a", 0, ["r1", "r2"], "seed"), batch("a", 1, ["r3"], "manual")],
    { replay: same },
  );
  assert.deepEqual(report.sessions[0]!.edges, ["seed>r1", "r1>r2", "manual>r3"]);
  const unknown = queueCaptureReport([batch("b", 0, ["r1", "r2"], null)], { replay: same });
  assert.equal(unknown.cohorts.ordinary.edges.total, 2);
  assert.equal(unknown.cohorts.ordinary.edges.tailUnknown, 1);
  assert.equal(unknown.cohorts.ordinary.partialBatches, 1);
});

test("a repeated capture counts once and a stale batch never appended gives way to its re-pick", () => {
  const appended = batch("a", 1, ["r3", "r4"], "r2", { capturedAt: 2_000 });
  const report = queueCaptureReport(
    [
      batch("a", 0, ["r1", "r2"], "seed"),
      batch("a", 0, ["r1", "r2"], "seed"),
      batch("a", 1, ["old1", "old2"], "r2", { capturedAt: 1_500 }),
      appended,
      appended,
    ],
    { replay: same },
  );
  assert.equal(report.duplicates, 2);
  assert.equal(report.superseded, 1);
  assert.deepEqual(report.sessions[0]!.edges, ["seed>r1", "r1>r2", "r2>r3", "r3>r4"]);
  assert.equal(report.cohorts.ordinary.batches.start, 1);
  assert.equal(report.cohorts.ordinary.batches.append, 1);
});

test("sessions whose order did not change, and empty batches, stay in the counts", () => {
  const report = queueCaptureReport(
    [
      batch("a", 0, ["r1", "r2"], "seed"),
      batch("b", 0, ["s1", "s2"], "seed2"),
      batch("c", 0, [], "seed3"),
    ],
    {
      replay: same,
      reorder: (row) => (row.sessionId === "a" ? ["r2", "r1"] : row.accepted),
    },
  );
  const ordinary = report.cohorts.ordinary;
  assert.equal(ordinary.sessions, 3);
  assert.equal(ordinary.sessionsWithoutChange, 2);
  assert.equal(ordinary.edges.total, 4);
  assert.equal(ordinary.edges.changed, 2);
});

test("profiles on both sides are complete, partial or missing; two common dimensions are eligible", () => {
  const row = batch("a", 0, ["r1", "r2", "r3", "r4"], "seed", {
    tailFeatures: features(0.5, 0.5, 0.5),
    candidates: [
      candidate("r1", features(0.6, 0.4, 0.5)),
      candidate("r2", features(0.6, null, 0.5)),
      candidate("r3", features(0.1, null, null)),
      // A missing cache: no features at all.
      candidate("r4"),
    ],
  });
  const edges = queueCaptureReport([row], { replay: same }).cohorts.ordinary.edges;
  assert.equal(edges.total, 4);
  assert.equal(edges.complete, 1);
  assert.equal(edges.partial, 2);
  assert.equal(edges.missing, 1);
  assert.equal(edges.eligible, 2);
});

test("played edges are the ones the queue actually reached in that order", () => {
  const report = queueCaptureReport(
    [
      batch("a", 0, ["r1", "r2", "r3"], "seed"),
      batch("a", 1, ["r4"], "r3", { reached: ["seed", "r1", "r3"] }),
    ],
    { replay: same },
  );
  assert.equal(report.cohorts.ordinary.edges.played, 1);
});

test("sampled Library seeds report apart, development apart from fresh evaluation", () => {
  const sampled = (sessionId: string, seed: string, cohort: "development" | "evaluation") =>
    batch(sessionId, 0, ["r1"], seed, {
      kind: "sampled-library-seed",
      cohort,
      seed: { id: seed, title: seed, artists: [] },
    });
  const report = queueCaptureReport(
    [
      batch("o", 0, ["r1"], "seed"),
      { ...sampled("d", "s1", "development"), session: { seedVideoIds: ["video000001"] } },
      { ...sampled("alias", "s3", "evaluation"), session: { seedVideoIds: ["video000001"] } },
      sampled("e1", "s1", "evaluation"),
      sampled("e2", "s2", "evaluation"),
    ],
    { replay: same },
  );
  assert.equal(report.cohorts.ordinary.sessions, 1);
  assert.equal(report.cohorts.development.sessions, 1);
  // An evaluation seed already used in development is not fresh: it is excluded.
  assert.equal(report.cohorts.evaluation.sessions, 1);
  assert.equal(report.excludedEvaluationSessions, 2);
});

test("baseline reproduction and first-play and append timings are reported", () => {
  const report = queueCaptureReport(
    [
      firstPlay("a", "seed", 40),
      firstPlay("b", "seed2", 60),
      batch("a", 0, ["r1"], "seed", { elapsedMs: 300 }),
      batch("a", 1, ["r2"], "r1", { elapsedMs: 500 }),
      batch("b", 0, ["s1"], "seed2", { elapsedMs: 100 }),
    ],
    { replay: (row) => (row.sessionId === "b" ? ["other"] : row.accepted) },
  );
  const ordinary = report.cohorts.ordinary;
  assert.equal(ordinary.reproduced, 2);
  assert.equal(ordinary.mismatched, 1);
  assert.deepEqual(ordinary.timings.firstPlay, { count: 2, medianMs: 40, maxMs: 60 });
  assert.deepEqual(ordinary.timings.start, { count: 2, medianMs: 100, maxMs: 300 });
  assert.deepEqual(ordinary.timings.append, { count: 1, medianMs: 500, maxMs: 500 });
});

test("a sampled seed is drawn uniformly from the Library songs not sampled before", () => {
  assert.equal(
    sampleCaptureSeed(["a", "b", "c"], new Set(["a"]), () => 0),
    "b",
  );
  assert.equal(
    sampleCaptureSeed(["a", "b", "c"], new Set(["a"]), () => 0.99),
    "c",
  );
  assert.equal(
    sampleCaptureSeed(["a"], new Set(["a"]), () => 0),
    null,
  );
});

test("a later cache fill at the seam cannot change the first edge's frozen evidence", () => {
  const full = features(0.5, 0.6, 0.7);
  const rows = [
    batch("a", 0, ["x"], "seed", { tailFeatures: full }),
    batch("a", 1, ["y"], "x", { tailFeatures: full, candidates: [candidate("y", full)] }),
  ];
  const edges = queueCaptureReport(rows, { replay: same }).cohorts.ordinary.edges;
  assert.equal(edges.complete, 1);
  assert.equal(edges.missing, 1);
});

import { startMagicQueue, magicArtistKey } from "@wave/core";
test("frozen append compares partial profiles at the edited seam only on a reproduced batch", () => {
  const song = (trackId: string) => ({
    trackId,
    artists: [magicArtistKey(trackId)],
    genre: null,
    style: null,
    source: "library",
    song: null,
    radio: null,
    score: 1,
  });
  const session = startMagicQueue({ kind: "track", id: "1", title: "Seed" }, [song("1")], {
    id: "s",
    random: () => 0,
    ytShare: 0,
  })!.session;
  const row = batch("s", 1, ["2", "3"], "4", {
    session: { ...session, batches: 1 },
    settings: { shuffle: false, faithfulness: 3 },
    tailArtists: [magicArtistKey("guest")],
    tailFeatures: features(0, 1, null),
    candidates: ["2", "3"].map((id) => ({
      ...candidate(id, id === "2" ? features(1, 0, 1) : features(0, 1, 0)),
      snapshot: song(id),
    })),
  });
  const edges = (extra: Partial<QueueCapture>) =>
    queueCaptureReport([{ ...row, ...extra }]).cohorts.ordinary.edges;
  assert.equal(edges({}).changed, 2);
  assert.equal(edges({}).partial, 1);
  assert.equal(edges({}).complete, 1);
  assert.equal(edges({ tailArtists: [magicArtistKey("3")] }).changed, 0);
  assert.equal(edges({ tailComplete: false }).changed, 0);
  assert.equal(edges({ accepted: ["3", "2"] }).changed, 0);
  assert.equal(edges({ settings: { shuffle: true, faithfulness: 3 } }).changed, 0);
  assert.equal(edges({ tailFeatures: features(0, 1, 1.2) }).complete, 1);
});
