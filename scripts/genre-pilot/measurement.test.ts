import assert from "node:assert/strict";
import test from "node:test";
import { replayPage, summarizeQueues, type QueueSession } from "./measurement.ts";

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

test("replays a captured radio page with the seed first and comparable families across sources", () => {
  const song = (videoId: string, video = false) => ({
    videoId,
    title: videoId,
    artists: [videoId],
    album: null,
    durationMs: 180000,
    explicit: false,
    video,
  });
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
