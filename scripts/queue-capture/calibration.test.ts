import assert from "node:assert/strict";
import test from "node:test";
import { startMagicQueue, magicArtistKey } from "../../packages/core/src/index.ts";
import type { QueueCapture } from "../../packages/client/src/queueCapture.ts";
import { radioStudy } from "../genre-pilot/radio-study.ts";
import { calibrate } from "./calibration.ts";

const row = (id: string, seed = "seed"): QueueCapture => {
  const song = (trackId: string) => ({
    trackId,
    artists: [magicArtistKey(trackId)],
    genre: null,
    style: null,
    source: "library" as const,
    song: null,
    radio: null,
    score: 1,
  });
  const session = startMagicQueue({ kind: "track", id: seed, title: "Seed" }, [song(seed)], {
    id,
    random: () => 0,
    ytShare: 0,
  })!.session;
  return {
    version: 1,
    platform: "desktop",
    kind: "ordinary",
    phase: "start",
    sessionId: id,
    capturedAt: 1,
    elapsedMs: 30,
    seed: { id: seed, title: "Seed", artists: [] },
    session,
    settings: { shuffle: false, faithfulness: 3 },
    playableTail: seed,
    tailComplete: true,
    tailArtists: song(seed).artists,
    tailFeatures: { energy: 0, valence: 0 },
    accepted: ["a", "b"],
    candidates: ["a", "b"].map((trackId, rank) => ({
      trackId,
      rank,
      score: 1,
      priority: 0,
      pool: "seed",
      recordingId: trackId,
      snapshot: song(trackId),
      features: { energy: 1 - rank, valence: 1 - rank, acousticness: 0 },
    })),
  };
};
test("replay measures the same partial entering jump and complete middle edge once", () => {
  const r = row("s");
  const result = calibrate([r, r, { ...row("stable"), tailComplete: false }]);
  assert.equal(result.cohorts.ordinary.sessionsWithoutChange, 1);
  assert.equal(result.cohorts.ordinary.edges.changed, 2);
  assert.equal(result.metrics.ordinary.start.moved, 2);
  assert.deepEqual(result.metrics.ordinary.start.jump, { pairs: 3, before: 2.5, after: 1.5 });
  assert.equal(result.metrics.ordinary.start.maxDisplacement, 1);
  assert.equal(result.metrics.ordinary.start.rejected, 0);
});

test("unsafe membership and a regression both keep the frozen order", () => {
  for (const [r, proposal] of [
    [row("bad"), ["b", "x"]],
    [{ ...row("worse"), tailFeatures: { energy: 1, valence: 1 } }, ["b", "a"]],
  ] as const) {
    const result = calibrate([r], () => proposal);
    assert.equal(result.cohorts.ordinary.edges.changed, 0);
    assert.equal(result.metrics.ordinary.start.rejected, 1);
  }
});
test("private shortlist requires authorized clips and excludes development seeds and duplicate excerpts", () => {
  const dev: QueueCapture = {
    ...row("dev", "used"),
    kind: "sampled-library-seed",
    cohort: "development",
  };
  const sampled: QueueCapture = {
    ...row("fresh", "new"),
    seedFeatures: { energy: 0, valence: 0 },
    kind: "sampled-library-seed",
    cohort: "evaluation",
    phase: "append",
    session: { ...(row("fresh", "new").session as object), batches: 1 },
  };
  const rows = [dev, row("reuse", "used"), row("other"), row("duplicate"), sampled];
  const clips = new Map(["seed", "used", "new", "a", "b"].map((id, i) => [id, "c" + i]));
  assert.equal(calibrate(rows).shortlist.length, 0);
  const result = calibrate(rows, undefined, clips);
  assert.equal(result.shortlist.length, 2);
  assert.deepEqual(result.shortlist.map((x) => x.source).sort(), ["evaluation", "ordinary"]);
  const seam = result.shortlist.find((x) => x.seam)!;
  assert.equal(seam.partial, true);
  assert.deepEqual(seam.trial.baseline, ["c2", "c3", "c4"]);
  assert.deepEqual(seam.trial.proposed, ["c2", "c4", "c3"]);
  assert.equal(result.study, null);
});
test("append replay receives the original seed independently of its edited tail and skips tuning overlap", () => {
  const first = row("s");
  const append: QueueCapture = {
    ...first,
    phase: "append",
    playableTail: "other",
    tailFeatures: { energy: 1, valence: 1 },
    session: { ...(first.session as object), batches: 1 },
  };
  const dev: QueueCapture = {
    ...row("dev", "used"),
    kind: "sampled-library-seed",
    cohort: "development",
  };
  const overlap: QueueCapture = {
    ...row("holdout", "used"),
    kind: "sampled-library-seed",
    cohort: "evaluation",
  };
  const visited: string[] = [];
  const result = calibrate([append, first, dev, overlap], (r, seed) => {
    visited.push(r.sessionId);
    if (r.phase === "append") assert.deepEqual(seed, { energy: 0, valence: 0 });
    return r.accepted;
  });
  assert.deepEqual(visited, ["s", "s", "dev"]);
  assert.equal(result.metrics.evaluation.start.batches, 0);
});
test("a full shortlist stays provisional, is order independent and never repeats a session", () => {
  const rows = Array.from({ length: 101 }, (_, i) => row(String(i), "seed" + i));
  const clips = new Map(["a", "b", ...rows.map((r) => r.seed.id)].map((id, i) => [id, "t" + i]));
  const result = calibrate(rows, undefined, clips);
  assert.equal(result.shortlist.length, 100);
  assert.equal(new Set(result.shortlist.map((w) => w.session)).size, 100);
  assert.deepEqual(calibrate(rows.toReversed(), undefined, clips).shortlist, result.shortlist);
  assert.equal(result.study, null);
  assert.equal(result.metrics.ordinary.start.edges.partial, 101);
  assert.equal(result.metrics.ordinary.start.edges.complete, 101);
  assert.equal(result.metrics.ordinary.start.edges.changed, 202);
});
test("a mislabeled seed cannot supply a listening context even when the batch reproduces", () => {
  const capture = { ...row("stale"), seed: row("other", "wrong").seed };
  const clips = new Map(["seed", "wrong", "a", "b"].map((id, i) => [id, "t" + i]));
  const result = calibrate([capture], undefined, clips);
  assert.equal(result.shortlist.length, 0);
  assert.equal(result.metrics.ordinary.start.rejected, 1);
});

test("both clients compare tail-only swaps with the frozen seed, including missing evidence", () => {
  for (const platform of ["mobile", "desktop"] as const) {
    const first = { ...row("s"), platform, tailFeatures: { energy: 1, valence: 1 } };
    const append: QueueCapture = {
      ...row("s"),
      platform,
      phase: "append",
      playableTail: "edited",
      session: { ...(first.session as object), batches: 1 },
    };
    const result = calibrate([first, append]);
    assert.equal(result.metrics.ordinary.append.moved, 0);
    assert.equal(result.tailOnly.ordinary.append.moved, 2);
    assert.ok(
      result.tailOnly.ordinary.append.seedDrift.after >
        result.tailOnly.ordinary.append.seedDrift.before,
    );
    const unknown = calibrate([append], () => ["b", "a"]);
    assert.equal(unknown.metrics.ordinary.append.rejected, 1);
    assert.equal(unknown.metrics.ordinary.append.seedDrift.pairs, 0);
  }
});

test("client coverage keeps cold and warm seeds separate and leaves unobserved requests unknown", () => {
  const first = row("warm");
  const result = calibrate([
    first,
    {
      ...row("cold"),
      platform: "mobile",
      tailFeatures: {},
      soundRequests: 2,
    },
  ]);
  assert.equal(result.clients.desktop.warm.start.library.usable, 2);
  assert.equal(result.clients.desktop.warm.start.requests.observations, 0);
  assert.equal(result.clients.mobile.cold.start.requests.count, 2);
  assert.equal(result.clients.mobile.cold.start.elapsedMs.total, 30);
  assert.equal(result.clients.mobile.cold.start.library.total, 2);
});

test("replay and the independent safety check agree on real radio score gaps", () => {
  const withScores = (scores: number[]) => {
    const original = row("real");
    return {
      ...original,
      candidates: original.candidates.map((candidate, i) => ({
        ...candidate,
        score: scores[i]!,
        snapshot: { ...(candidate.snapshot as object), score: scores[i]! },
      })),
    };
  };
  const result = calibrate([withScores([10 / 1.1, 10 / 1.2])]);
  assert.equal(result.metrics.ordinary.start.moved, 2);
  assert.equal(result.metrics.ordinary.start.rejected, 0);
  assert.equal(
    calibrate([withScores([9, 7])], () => ["b", "a"]).metrics.ordinary.start.rejected,
    1,
  );
});

test("provisional radio studies replay silent starts only and keep partial evidence separate", () => {
  const fixture = row("example");
  const candidates = fixture.candidates.map((c) => ({
    ...c,
    recordingId: c.trackId === "a" ? "one" : "two",
  }));
  const input = {
    ...fixture,
    candidates,
    kind: "sampled-library-seed",
    cohort: "development",
    settings: { ...fixture.settings, silent: true },
    session: { ...(fixture.session as object), seedVideoIds: ["original"] },
  };
  const local = new Map([
    ["seed", "original"],
    ["a", "one"],
    ["b", "two"],
  ]);
  const study = (x: unknown) =>
    radioStudy(JSON.stringify(x), local, (v) => ({ energy: v === "one" ? 1 : 0, valence: 0 }));
  assert.equal(study({ ...input, candidates: fixture.candidates }).changed, 0);
  const result = study(input);
  assert.equal(result.changed, 1);
  assert.equal(result.seedAware.edges.partial, 2);
  assert.equal(result.seedAware.edges.complete, 0);
  assert.equal(result.withSound, 1);
  assert.throws(() => study({ ...input, cohort: "evaluation" }));
  assert.throws(() => study([input, input]));
  assert.throws(() => study({ ...input, accepted: ["b", "a"] }));
  local.set("seed", "changed");
  assert.throws(() => study(input));
});
