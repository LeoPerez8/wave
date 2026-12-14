import assert from "node:assert/strict";
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { priorSongTaste } from "./prior-song-taste.ts";
import { join } from "node:path";
import {
  magicTransitionDistance,
  sharedSoundDimensions,
  type SoundProfile,
  parseMagicSession,
  magicRadioExclusions,
  compareMagicReserve,
  type RankedRadioSong,
} from "../../packages/core/src/index.ts";
import { queueCaptureTransitionOrder } from "../../packages/client/src/queueCapture.ts";
import { prepareRadioStudy, summarizeRadioStudy } from "./radio-study.ts";

/** Drop the entire position when one arm lacks comparable sound. */
export function matchedDistances(edges: [SoundProfile, SoundProfile][]) {
  const keys = sharedSoundDimensions(edges.flat());
  if (keys.length < 2) return null;
  const restrict = (p: SoundProfile) => Object.fromEntries(keys.map((k) => [k, p[k]]));
  return edges.map(([a, b]) =>
    magicTransitionDistance("a", "b", {
      features: new Map([
        ["a", restrict(a)],
        ["b", restrict(b)],
      ]),
    })!,
  );
}

type Row = ReturnType<typeof prepareRadioStudy>["rows"][number];

function replay(row: Row, taste: ReadonlyMap<string, number>, personalize: boolean) {
  assert.equal(row.platform, "desktop");
  assert.equal(row.accepted.length, 9);
  const session = parseMagicSession(row.session);
  assert(
    session &&
      session.id === row.sessionId &&
      session.seed.id === row.seed.id &&
      row.tailComplete &&
      row.tailArtists?.length,
  );
  const candidates = row.candidates.map((c) => {
    const song = c.snapshot as RankedRadioSong;
    assert(song.trackId === c.trackId && song.score === c.score && Number.isFinite(c.score));
    assert.equal(song.source, c.trackId.startsWith("yt:") ? "stream" : "library");
    if (song.song) assert(song.song.videoId === c.recordingId);
    const providerPosition = song.radio?.position ?? null;
    const preference = c.verifiedVideo ? taste.get(c.verifiedVideo) : undefined;
    return {
      ...c,
      recordingId: c.verifiedVideo ?? c.recordingId,
      artists: song.artists,
      source: song.source,
      providerPosition,
      available: true,
      preference,
      // No preference term in the main study. Unknown songs in the
      // separate history experiment retain Core's neutral weight.
      ...(personalize ? { taste: preference ?? 0.5 } : {}),
    };
  });
  const byId = new Map(candidates.map((c) => [c.trackId, c]));
  assert.equal(byId.size, candidates.length);
  const features = new Map<string, SoundProfile>(candidates.map((c) => [c.trackId, c.features]));
  features.set(row.seed.id, row.seedFeatures);
  const excluded = magicRadioExclusions(
    session,
    candidates.flatMap((c) => (c.snapshot as RankedRadioSong).song ?? []),
  );
  const start = performance.now();
  const adjacent = queueCaptureTransitionOrder(row, row.seedFeatures);
  const mid = performance.now();
  const { songs: wider, reason } = compareMagicReserve(candidates, {
    prior: adjacent,
    baseline: row.accepted,
    seedTrackId: row.seed.id,
    precedingTrackId: row.seed.id,
    precedingArtists: row.tailArtists,
    excluded,
    features,
  });
  const elapsed = performance.now() - mid;
  const original = row.accepted.map((id) => byId.get(id)!);
  const arms = [original, adjacent.map((id) => byId.get(id)!), wider];
  const quotas = (order: typeof wider) =>
    order.map((c) => [c.source, c.priority, c.pool].join("/")).sort();
  const profile = (id: string) => features.get(id) ?? {};
  const edges = original.map((_, i) => {
    const pairs = arms.map((order): [SoundProfile, SoundProfile] => [
      profile(order[i - 1]?.trackId ?? row.seed.id),
      profile(order[i]!.trackId),
    ]);
    return {
      jump: matchedDistances(pairs),
      drift: matchedDistances(pairs.map(([, to]) => [row.seedFeatures, to])),
      coverage: pairs.map((pair) => sharedSoundDimensions(pair).length),
    };
  });
  const stats = arms.map((order, index) => {
    assert.deepEqual(quotas(order), quotas(original));
    assert(order.every((c, i) => c.priority === original[i]!.priority));
    assert.equal(new Set(order.map((c) => c.trackId)).size, order.length);
    assert.equal(new Set(order.map((c) => c.recordingId ?? c.trackId)).size, order.length);
    assert(
      order.every(
        (c) =>
          c.trackId !== row.seed.id &&
          (!c.recordingId || !session.seedVideoIds.includes(c.recordingId)) &&
          !excluded.has(c.trackId) &&
          !excluded.has("yt:" + c.recordingId),
      ),
    );
    const moved = order.map((c, i) =>
      row.accepted.includes(c.trackId) ? Math.abs(i - row.accepted.indexOf(c.trackId)) : null,
    );
    const repeats = order.filter((c, i) =>
      c.artists.some((a) => (order[i - 1]?.artists ?? row.tailArtists!).includes(a)),
    ).length;
    return {
      changed: Number(moved.some((d) => d !== 0)),
      moved: moved.filter((d) => d !== 0).length,
      changedEdges: moved.filter((d, i) => d !== 0 || (i > 0 && moved[i - 1] !== 0)).length,
      incoming: moved.filter((d) => d === null).length,
      displacement: Math.max(...moved.map((d) => d ?? 0)),
      repeats,
      artists: new Set(order.flatMap((c) => c.artists)).size,
      library: order.filter((c) => c.source === "library").length,
      score: order.reduce((s, c) => s + c.score, 0),
      position: order.reduce((s, c) => s + (c.providerPosition ?? 0), 0),
      known: order.filter((c) => c.preference !== undefined).length,
      preference: order.reduce((s, c) => s + (c.preference ?? 0.5), 0),
      radio: order.filter((c) => c.providerPosition !== null).length,
      jump: edges.reduce((s, e) => s + (e.jump?.[index] ?? 0), 0),
      drift: edges.reduce((s, e, i) => s + (e.drift?.[index] ?? 0) / (i + 1), 0),
      complete: edges.filter((e) => e.coverage[index] === 3).length,
      partial: edges.filter((e) => [1, 2].includes(e.coverage[index]!)).length,
      usable: edges.filter((e) => e.coverage[index]! >= 2).length,
      lost: edges.filter((e) => e.coverage[0]! >= 2 && e.coverage[index]! < 2).length,
    };
  });
  // Audit the selector against the original order, independently of its utility.
  const [baseline, , selected] = stats;
  assert(selected!.repeats <= baseline!.repeats);
  assert(selected!.artists >= baseline!.artists);
  assert(selected!.score + 1e-9 >= baseline!.score - 0.05 * Math.abs(baseline!.score));
  assert.equal(selected!.lost, 0);
  assert(selected!.drift <= baseline!.drift + 1e-9);
  return {
    reason,
    candidates: candidates.length,
    usable: candidates.filter((c) => sharedSoundDimensions([c.features]).length >= 2).length,
    seed: row.seed,
    edges,
    stats,
    orders: arms.map((order) => order.map((c) => c.trackId)),
    ms: [mid - start, elapsed, mid - start + elapsed],
  };
}

function summarize(rows: ReturnType<typeof replay>[]) {
  const edges = rows.flatMap((row) => row.edges);
  const stats = rows[0]!.stats.map((_, i) => {
    const totals = { ...rows[0]!.stats[i]! };
    for (const k of Object.keys(totals) as (keyof typeof totals)[]) {
      const values = rows.map((r) => r.stats[i]![k]);
      totals[k] = k === "displacement" ? Math.max(...values) : values.reduce((a, b) => a + b);
    }
    return totals;
  });
  const ms = [0, 1, 2].map((i) => rows.map((r) => r.ms[i]!).sort((a, b) => a - b));
  return {
    reasons: Object.fromEntries(
      [...Map.groupBy(rows, (r) => r.reason)].map(([reason, group]) => [reason, group.length]),
    ),
    candidates: rows.reduce((sum, row) => sum + row.candidates, 0),
    usable: rows.reduce((sum, row) => sum + row.usable, 0),
    sessions: rows.length,
    total: edges.length,
    jumpPairs: edges.filter((e) => e.jump).length,
    driftPairs: edges.filter((e) => e.drift).length,
    stats,
    ms: ms.map((x) => ({
      median: (x[Math.floor(x.length / 2)]! + x[Math.floor((x.length - 1) / 2)]!) / 2,
      p95: x[Math.ceil(x.length * 0.95) - 1],
      max: x.at(-1),
    })),
  };
}

export function compareRadio(
  directory: string,
  withHistory: boolean,
  data: string,
  local: Map<string, string>,
  resolve: Parameters<typeof prepareRadioStudy>[2],
) {
  if (data !== readFileSync(join(directory, "frozen-50.jsonl"), "utf8"))
    throw Error("Development captures changed");
  const stable = new Map<string, string>(
    Object.entries(
      JSON.parse(readFileSync(join(directory, "all-candidates/stable-local.json"), "utf8")),
    ),
  );
  const captured = prepareRadioStudy(data, local, resolve);
  const extended = prepareRadioStudy(data, local, resolve, stable);
  const cutoff = Math.min(...captured.rows.map((row) => row.capturedAt));
  const taste = withHistory
    ? readTaste(join(directory, "../pc-fix-2151/before.db"), cutoff)
    : new Map<string, number>();
  const strict = experiment(captured, taste, false);
  const exploratory = experiment(extended, taste, false);
  const personalized = withHistory ? experiment(extended, taste, true) : undefined;
  writeFileSync(
    join(directory, "comparison.json"),
    JSON.stringify({ strict, exploratory, personalized }),
    {
      mode: 0o600,
    },
  );
  console.log(
    JSON.stringify({
      strict: strict.summary,
      exploratory: exploratory.summary,
      personalized: personalized?.summary,
    }),
  );
}

function readTaste(path: string, cutoff: number) {
  const wal = statSync(path + "-wal", { throwIfNoEntry: false });
  if (wal?.size) throw Error("Expected a checkpointed Library snapshot");
  if (!(statSync(path).mtimeMs < cutoff)) throw Error("Expected a pre-capture Library snapshot");
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return priorSongTaste(db, cutoff);
  } finally {
    db.close();
  }
}

function experiment(
  study: ReturnType<typeof prepareRadioStudy>,
  taste: ReadonlyMap<string, number>,
  personalize: boolean,
) {
  const control = summarizeRadioStudy(study);
  assert.equal(control.sessions, 50);
  assert.equal(control.seedAware.rejected, 0);
  const results = study.rows.map((row) => replay(row, taste, personalize));
  const all = summarize(results);
  assert.equal(all.stats[1]!.changed, control.changed);
  assert.equal(all.jumpPairs, control.seedAware.jump.pairs);
  assert.equal(all.driftPairs, control.seedAware.seedDrift.pairs);
  assert(Math.abs(all.stats[1]!.jump - control.seedAware.jump.after) < 1e-9);
  assert(Math.abs(all.stats[1]!.drift - control.seedAware.seedDrift.after) < 1e-9);
  const groups = [summarize(results.slice(0, 25)), summarize(results.slice(25))];
  const summary = { all, groups, control, historyAvailable: taste.size > 0, personalize };
  return { summary, results };
}
