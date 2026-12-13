import assert from "node:assert/strict";
import test from "node:test";
import {
  completeMagicRadioBatch,
  completeMagicRadioBatchSteps,
  finishSteps,
  parseMagicSession,
  magicArtistKey,
  magicSignal,
  startMagicQueue,
  magicQueueTransitionOrder,
  type MagicQueueTransitionSong,
} from "./index.ts";

const song = (
  trackId: string,
  score: number,
  pool = "seed",
  artists: readonly string[] = [trackId],
): MagicQueueTransitionSong => ({ trackId, score, pool, priority: 0, artists });
const styles = new Map([
  ["quiet", ["ambient"]],
  ["club", ["house"]],
  ["bridge", ["ambient", "house"]],
  ["house", ["house"]],
]);
const options = {
  enabled: true,
  precedingTrackId: "quiet",
  styles,
  scoreTolerance: 0.05,
  improvementThreshold: 0.05,
};

test("a qualified neighboring exchange smooths the actual entering edge without changing membership", () => {
  const batch = [song("club", 1), song("bridge", 0.98)];
  assert.deepEqual(
    magicQueueTransitionOrder(batch, options).map(({ trackId }) => trackId),
    ["bridge", "club"],
  );
});

test("disabled, unknown, non-neighbor, pool, priority and score-gap cases keep their order", () => {
  const batch = [song("club", 1), song("bridge", 0.8)];
  assert.deepEqual(magicQueueTransitionOrder(batch, { ...options, enabled: false }), batch);
  assert.deepEqual(
    magicQueueTransitionOrder(batch, { ...options, precedingTrackId: "unknown" }),
    batch,
  );
  assert.deepEqual(magicQueueTransitionOrder(batch, { ...options, styles: new Map() }), batch);
  assert.deepEqual(magicQueueTransitionOrder(batch, { ...options, scoreTolerance: 0.01 }), batch);
  assert.deepEqual(
    magicQueueTransitionOrder([batch[0]!, song("bridge", 0.98, "liked")], options).map(
      ({ trackId }) => trackId,
    ),
    ["club", "bridge"],
  );
  assert.deepEqual(
    magicQueueTransitionOrder([batch[0]!, { ...batch[1]!, priority: 1 }], options).map(
      ({ trackId }) => trackId,
    ),
    ["club", "bridge"],
  );
});

test("each automatic song moves at most one place and artist limits remain intact", () => {
  const batch = [song("club", 1), song("bridge", 0.99), song("house", 0.98)];
  const result = magicQueueTransitionOrder(batch, options);
  assert.deepEqual(
    result.map(({ trackId }) => trackId),
    ["bridge", "club", "house"],
  );
  assert.deepEqual(
    magicQueueTransitionOrder(batch, {
      ...options,
      precedingTrackId: "quiet",
      styles: new Map([...styles, ["club", ["ambient"]], ["house", ["house"]]]),
    }).map(({ trackId }) => trackId),
    ["club", "bridge", "house"],
  );
});

test("cached features can compare transitions without style labels", () => {
  const features = new Map([
    ["quiet", { energy: 0.1, valence: 0.2, acousticness: 0.9, mode: 0 as const }],
    ["club", { energy: 0.9, valence: 0.8, acousticness: 0.1, mode: 1 as const }],
    ["bridge", { energy: 0.2, valence: 0.3, acousticness: 0.8, mode: 0 as const }],
  ]);
  assert.deepEqual(
    magicQueueTransitionOrder([song("club", 1), song("bridge", 0.99)], {
      enabled: true,
      precedingTrackId: "quiet",
      features,
    }).map(({ trackId }) => trackId),
    ["bridge", "club"],
  );
});

test("the same evidence always produces the same order without mutating persisted candidates", () => {
  const batch = [song("club", 1), song("bridge", 0.99)];
  const before = structuredClone(batch);
  const first = magicQueueTransitionOrder(batch, options);
  const second = magicQueueTransitionOrder(batch, options);
  assert.deepEqual(first, second);
  assert.deepEqual(batch, before);
  assert.equal(new Set(first.map(({ trackId }) => trackId)).size, batch.length);
});

test("the anchor's other artists and non-finite scores prevent swaps", () => {
  const pair = [song("club", 1), song("bridge", 0.99, "seed", ["guest", "anchor"])];
  assert.deepEqual(
    magicQueueTransitionOrder(pair, { ...options, precedingArtists: ["anchor"] }),
    pair,
  );
  const bad = [song("club", NaN), song("bridge", 1)];
  assert.deepEqual(magicQueueTransitionOrder(bad, options), bad);
});

const ranked = (trackId: string, style: string) => ({
  trackId,
  artists: [magicArtistKey(trackId)],
  styles: [style],
  genre: null,
  style: null,
  source: "library" as const,
  score: 1,
  radio: null,
  song: null,
});
test("final order is shared by sliced completion, the queue and restored history", () => {
  const preceding = ranked("1", "house");
  const session = startMagicQueue({ kind: "track", id: "1", title: "Seed" }, [preceding], {
    id: "session",
    random: () => 0,
    ytShare: 0,
  })!.session;
  const batch = [ranked("2", "grunge"), ranked("3", "house")];
  const context = { preceding, shuffle: false, faithfulness: 3 };
  const args = [session, batch, [], undefined, undefined, () => context] as const;
  const completed = completeMagicRadioBatch(...args);
  assert.deepEqual(completed.trackIds, ["3", "2"]);
  assert.deepEqual(finishSteps(completeMagicRadioBatchSteps(...args)), completed);
  assert.deepEqual(parseMagicSession(JSON.parse(JSON.stringify(completed.session)))?.used, [
    "1",
    "3",
    "2",
  ]);
  for (const bypass of [{ shuffle: true }, { faithfulness: 5 }]) {
    assert.deepEqual(
      completeMagicRadioBatch(session, batch, [], undefined, undefined, () => ({
        ...context,
        ...bypass,
      })).trackIds,
      ["2", "3"],
    );
  }
  const skipped = magicSignal(session, { kind: "skip", song: preceding });
  assert.deepEqual(
    completeMagicRadioBatch(skipped, batch, [], undefined, undefined, () => context).trackIds,
    ["2", "3"],
  );
});
