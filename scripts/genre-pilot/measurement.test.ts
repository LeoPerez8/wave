import assert from "node:assert/strict";
import test from "node:test";
import {
  compareTransitions,
  randomizedBlindPairs,
  replayPage,
  scoreBlindResponses,
  summarizeQueues,
  type QueueSession,
  type TransitionCase,
  type TransitionResult,
} from "./measurement.ts";

const sessions: QueueSession[] = [
  {
    id: "session-a",
    batches: [
      {
        id: "first",
        songs: [
          {
            recording: "a",
            evidence: [{ origin: "labels", family: "Electronic", style: "Ambient" }],
            features: { dj: { energy: 0.1, valence: 0.4, acousticness: 0.9, mode: 0 } },
          },
          {
            recording: "b",
            evidence: [{ origin: "labels", family: "Electronic", provisional: true }],
            features: { dj: { energy: 0.2, valence: 0.5, acousticness: 0.8, mode: 0 } },
          },
        ],
      },
      {
        id: "append",
        songs: [
          {
            recording: "c",
            evidence: [
              { origin: "labels", family: "Electronic", style: "House", provisional: true },
            ],
            features: { dj: null },
          },
        ],
      },
    ],
  },
  { id: "session-b", batches: [{ id: "only", songs: [{ recording: "a", evidence: [] }] }] },
];

test("queue evidence counts comparable transitions across append boundaries, not sessions", () => {
  const summary = summarizeQueues(sessions);

  assert.equal(summary.queueEntries, 4);
  assert.equal(summary.recordings, 3);
  assert.equal(summary.batches, 3);
  assert.equal(summary.adjacentPairs, 2);
  assert.deepEqual(summary.comparablePairs, {
    family: 2,
    style: 0,
    provisionalHint: 1,
    soundFeatures: 1,
  });
  assert.deepEqual(summary.byOrigin.labels, {
    recordings: 3,
    families: 3,
    styles: 2,
    provisionalHints: 2,
    soundFeatures: 0,
  });
});

test("baseline orders preserve session, batch and song order", () => {
  assert.deepEqual(summarizeQueues(sessions).orders, [
    {
      session: "session-a",
      batches: [
        { batch: "first", recordings: ["a", "b"] },
        { batch: "append", recordings: ["c"] },
      ],
    },
    { session: "session-b", batches: [{ batch: "only", recordings: ["a"] }] },
  ]);
});

test("an adjacent pair counts once even when several origins support it", () => {
  const summary = summarizeQueues([
    {
      id: "session",
      batches: [
        {
          id: "batch",
          songs: [
            {
              recording: "left",
              evidence: [
                { origin: "tags", family: "Rock" },
                { origin: "artist", family: "Rock" },
              ],
            },
            {
              recording: "right",
              evidence: [
                { origin: "tags", family: "Rock" },
                { origin: "artist", family: "Rock" },
              ],
            },
          ],
        },
      ],
    },
  ]);

  assert.equal(summary.adjacentPairs, 1);
  assert.equal(summary.comparablePairs.family, 1);
});

test("measures retained style arrays on radio pairs and per-origin coverage", () => {
  const summary = summarizeQueues([
    {
      id: "session",
      batches: [
        {
          id: "batch",
          songs: [
            { recording: "left", evidence: [{ origin: "profile", styles: ["house", "pagode"] }] },
            { recording: "right", evidence: [{ origin: "profile", styles: ["pagode"] }] },
          ],
        },
      ],
    },
  ]);

  assert.equal(summary.comparablePairs.style, 1);
  assert.equal(summary.byOrigin.profile?.styles, 2);
});

const song = (videoId: string, video = false) => ({
  videoId,
  title: videoId,
  artists: [videoId],
  album: null,
  durationMs: 180000,
  explicit: false,
  video,
});

test("replays a captured radio page with the seed first and comparable families across sources", () => {
  const pool = {
    seed: song("seed"),
    page: [song("seed"), song("video", true), song("next"), song("next")],
  };
  const lookup = new Map(
    ["seed", "next"].map((recording) => [
      recording,
      { recording, genres: ["Rock"], evidence: [{ origin: recording, family: "rock" }] },
    ]),
  );
  const summary = summarizeQueues([replayPage("sample", pool, lookup)]);
  assert.deepEqual(summary.orders[0]?.batches[0]?.recordings, ["seed", "next"]);
  assert.equal(summary.comparablePairs.family, 1);
  assert.equal(summary.comparablePairs.style, 0);
});

const transitionFixture: TransitionCase = {
  session: "synthetic-session",
  seed: {
    trackId: "seed",
    recording: "seed",
    artists: ["seed-artist"],
    pool: "radio",
    priority: 0,
    score: Infinity,
    styles: ["ambient"],
    features: { dj: { energy: 0.1, valence: 0.2, acousticness: 0.9, mode: 0 } },
  },
  candidates: [
    {
      trackId: "club",
      recording: "club",
      artists: ["club-artist"],
      pool: "radio",
      priority: 0,
      score: 1,
      styles: ["house"],
      features: { dj: { energy: 0.9, valence: 0.8, acousticness: 0.1, mode: 1 } },
    },
    {
      trackId: "bridge",
      recording: "bridge",
      artists: ["bridge-artist"],
      pool: "radio",
      priority: 0,
      score: 0.99,
      styles: ["ambient", "house"],
      features: { dj: { energy: 0.2, valence: 0.3, acousticness: 0.8, mode: 0 } },
    },
  ],
};

test("compares baseline, style, feature and combined variants on the same fixture", () => {
  const variants = (["baseline", "styles", "features", "combined"] as const).map((variant) =>
    compareTransitions([transitionFixture], variant),
  );
  assert.deepEqual(
    variants.map((row) => row.sessions[0]?.baseline),
    [
      ["club", "bridge"],
      ["club", "bridge"],
      ["club", "bridge"],
      ["club", "bridge"],
    ],
  );
  assert.deepEqual(
    variants.map((row) => row.sessions[0]?.order),
    [
      ["club", "bridge"],
      ["club", "bridge"],
      ["bridge", "club"],
      ["bridge", "club"],
    ],
  );
  assert.equal(variants[1]?.constraintViolations, 0);
  assert.equal(variants[1]?.changedTransitions, 0);
  assert.equal(variants[2]?.changedTransitions, 2);
});

test("randomizes blind pair order without exposing method names", () => {
  const baseline = compareTransitions([transitionFixture], "baseline");
  const combined = compareTransitions([transitionFixture], "combined");
  const rows = randomizedBlindPairs([baseline, combined], () => 0.75);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], {
    id: "comparison-1",
    session: 0,
    transition: 0,
    order: ["B", "A"],
    smoothness: null,
    seedFit: null,
  });
  assert.equal(JSON.stringify(rows).includes("combined"), false);
});

test("samples at most 40 changed transitions before assigning blind order", () => {
  const baselineOrder = Array.from({ length: 50 }, (_, index) => `song-${index}`);
  const proposedOrder = [...baselineOrder].reverse();
  const result = (
    variant: "baseline" | "combined",
    order: readonly string[],
  ): TransitionResult => ({
    variant,
    sessions: [{ session: "private", baseline: baselineOrder, order }],
    changedTransitions: 50,
    comparableTransitions: 50,
    candidateTransitions: 50,
    displacedCandidates: 50,
    changedShare: 1,
    jumpsAboveHalfBefore: 0,
    jumpsAboveHalfAfter: 0,
    adjacentArtistRepeatsBefore: 0,
    adjacentArtistRepeatsAfter: 0,
    constraintViolations: 0,
    elapsedMs: 1,
  });
  const rows = randomizedBlindPairs(
    [result("baseline", baselineOrder), result("combined", proposedOrder)],
    () => 0.25,
  );
  assert.equal(rows.length, 40);
  assert.equal(new Set(rows.map((row) => row.id)).size, 40);
  assert.equal(
    rows.every((row) => row.order[0] === "A"),
    true,
  );
});

test("scores blinded votes with ties and abstentions and enforces the 40-comparison gate", () => {
  const insufficient = scoreBlindResponses([
    { order: ["A", "B"], smoothness: "tie", seedFit: "A" },
    { order: ["B", "A"], smoothness: null, seedFit: null },
  ]);
  assert.deepEqual(insufficient, {
    comparisons: 2,
    smoothnessWins: 0,
    smoothnessLosses: 0,
    ties: 1,
    abstentions: 1,
    seedFitWins: 0,
    seedFitLosses: 1,
    seedFitTies: 0,
    status: "inconclusive",
  });
  const enough = Array.from({ length: 40 }, (_, index) => ({
    order: index % 2 ? (["B", "A"] as const) : (["A", "B"] as const),
    smoothness: index < 26 !== !!(index % 2) ? ("B" as const) : ("A" as const),
    seedFit: index < 20 !== !!(index % 2) ? ("B" as const) : ("A" as const),
  }));
  assert.equal(scoreBlindResponses(enough).status, "passes");
  assert.equal(scoreBlindResponses(enough, 1).status, "does not pass");
  assert.equal(scoreBlindResponses([...enough, enough[0]!]).status, "inconclusive");
});

test("a vote is for the displayed position even when the proposal comes first", () => {
  const reversed = scoreBlindResponses([{ order: ["B", "A"], smoothness: "A", seedFit: "B" }]);
  assert.equal(reversed.smoothnessWins, 1);
  assert.equal(reversed.seedFitLosses, 1);
});

test("moving a pair also changes the edge into the next unmoved song", () => {
  const last = {
    ...transitionFixture.candidates[0]!,
    trackId: "tail",
    artists: ["tail"],
    score: 0,
  };
  const sample = { ...transitionFixture, candidates: [...transitionFixture.candidates, last] };
  const result = compareTransitions([sample], "features");
  assert.equal(result.changedTransitions, 3);
  assert.equal(result.displacedCandidates, 2);
});
