import assert from "node:assert/strict";
import test from "node:test";
import {
  compareMagicReserve,
  selectMagicReserve,
  type MagicReserveSong,
  type MagicReserveOptions,
} from "./index.ts";

const song = (trackId: string, overrides: Partial<MagicReserveSong> = {}): MagicReserveSong => ({
  trackId,
  artists: [trackId],
  score: 8,
  pool: "seed",
  priority: 0,
  source: "stream",
  recordingId: trackId,
  available: true,
  providerPosition: 2,
  ...overrides,
});
const options = (...baseline: string[]): MagicReserveOptions => ({
  baseline,
  seedTrackId: "seed",
  precedingTrackId: "tail",
  precedingArtists: ["previous"],
  excluded: new Set(["used", "yt:used-video"]),
  features: new Map(),
});
const ids = (songs: readonly MagicReserveSong[], o: MagicReserveOptions) =>
  selectMagicReserve(songs, o).map((s) => s.trackId);

test("a short reserve excludes the seed, playable tail, previous songs and recording aliases", () => {
  const candidates = [
    song("seed"),
    song("tail"),
    song("used"),
    song("alias", { recordingId: "used-video" }),
    song("offline", { available: false }),
    song("a"),
    song("same", { recordingId: "a" }),
    song("b"),
  ];
  assert.deepEqual(ids(candidates, options("a", "b", "offline")), ["a", "b"]);
});

test("known videos exclude aliases of local seeds, the tail, used tracks and picks", () => {
  const rows = ["seed", "tail", "used", "picked"].flatMap((id) => [
    song(id, { source: "library", recordingId: id + "-video", available: id === "picked" }),
    song("yt:" + id + "-video", { recordingId: null, taste: 1 }),
  ]);
  const selected = ids([...rows, song("safe")], options("picked", "safe"));
  assert.deepEqual(selected, ["picked", "safe"]);
});

const sounds = (profiles: Record<string, number>) =>
  new Map(
    Object.entries(profiles).map(([id, n]) => [id, { energy: n, valence: n, acousticness: n }]),
  );
test("the actual tail leads into a bridge from the reserve, preserving source and priority", () => {
  const candidates = [
    song("far"),
    song("near", { source: "library" }),
    song("bridge"),
    song("wrong", { priority: 1, taste: 1 }),
    song("other", { pool: "liked", taste: 1 }),
  ];
  const o = {
    ...options("far", "near"),
    features: sounds({ seed: 0, tail: 0.6, far: 1, near: 0, bridge: 0.3, wrong: 0, other: 0 }),
  };
  assert.deepEqual(ids(candidates, o), ["bridge", "near"]);
});

test("removing evidence cannot win by hiding an abrupt transition", () => {
  const o = { ...options("known"), features: sounds({ seed: 0, tail: 0, known: 1 }) };
  assert.deepEqual(ids([song("known"), song("unknown", { taste: 1 })], o), ["known"]);
});

test("without sound the existing personal preference can outweigh a provider's first result", () => {
  const candidates = [
    song("first", { providerPosition: 0, taste: 0.1 }),
    song("preferred", { providerPosition: 20, taste: 0.8 }),
  ];
  assert.deepEqual(ids(candidates, options("first")), ["preferred"]);
});

test("a smooth append cannot buy an artist repeat, a low relevance pick or weaker seed fit", () => {
  const candidates = [
    song("base"),
    song("weak", { score: 6, taste: 1 }),
    song("repeat", { artists: ["previous"], taste: 1 }),
    song("drift", { taste: 1 }),
  ];
  const o = {
    ...options("base"),
    features: sounds({ seed: 0, tail: 1, base: 0.3, weak: 0.2, repeat: 0.2, drift: 0.8 }),
  };
  assert.deepEqual(ids(candidates, o), ["base"]);
});

test("ten recommendations can still improve when a tempting reserve pick exceeds the score budget", () => {
  const baseline = Array.from({ length: 10 }, (_, i) => String(i));
  const rows = baseline.map((id) => song(id));
  const reserve = [song("valid", { taste: 0.8 }), song("over", { taste: 1, score: 1 })];
  const selected = ids([...rows, ...reserve], options(...baseline));
  assert.equal(selected.length, 10);
  assert.ok(selected.includes("valid"));
  assert.ok(!selected.includes("over"));
});

test("extra sound fields cannot mask worse seed fit on the comparable core dimensions", () => {
  const full = { danceability: 0, tempo: 120, speechiness: 0, liveness: 0, instrumentalness: 0 };
  const features = new Map([
    ["seed", { energy: 0, valence: 0, acousticness: 0, ...full }],
    ["tail", { energy: 0, valence: 0, acousticness: 0, ...full }],
    ["base", { energy: 0, valence: 0, acousticness: 0 }],
    ["other", { energy: 0.5, valence: 0.5, acousticness: 0.5, ...full }],
  ]);
  assert.deepEqual(ids([song("base"), song("other")], { ...options("base"), features }), ["base"]);
});

test("a measurable edge cannot migrate to another position to hide its jump", () => {
  const rows = [song("unknown"), song("a"), song("b")];
  const o = { ...options("unknown", "a", "b"), features: sounds({ tail: 0, a: 0, b: 1 }) };
  // Only the final edge was measurable. Moving unknown last hides that jump.
  assert.deepEqual(ids(rows, o), o.baseline);
});

test("the discovery bonus also protects the number of distinct credited artists", () => {
  const duet = song("duet", { artists: ["a", "b"] });
  assert.deepEqual(ids([duet, song("solo", { taste: 1 })], options("duet")), ["duet"]);
});

test("reserve search keeps a scarce measured pair for the end even with many early permutations", () => {
  const candidates = Array.from({ length: 10 }, (_, i) =>
    song(String(i), { taste: i >= 8 ? 1 : 0 }),
  );
  const baseline = candidates.slice(1).map((s) => s.trackId);
  const o = { ...options(...baseline), features: sounds({ tail: 0, 8: 0, 9: 1 }) };
  const result = compareMagicReserve([song("best", { taste: 0.5 }), ...candidates], o);
  assert.equal(result.reason, "improved");
  assert.ok(result.songs.some((s) => s.trackId === "best"));
  assert.deepEqual(new Set(result.songs.slice(-2).map((s) => s.trackId)), new Set(["8", "9"]));
});

test("closest seed match stays early even when reversing would smooth an append", () => {
  const o = {
    ...options("close", "far"),
    features: sounds({ seed: 0, tail: 1, close: 0, far: 1 }),
    prior: ["far", "close"],
  };
  const result = compareMagicReserve([song("close"), song("far")], o);
  assert.equal(result.reason, "no-gain");
  assert.deepEqual(
    result.songs.map((s) => s.trackId),
    o.baseline,
  );
});
