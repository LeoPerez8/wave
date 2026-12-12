import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  artistGraph,
  djArtistTile,
  djMoodFiltered,
  djVarietyMoodPools,
  EMPTY_QUEUE,
  MAGIC_QUEUE_CONTEXT,
  magicArtistKey,
  magicStandIn,
  reduceQueue,
  magicSessionMoods,
  magicVarietySession,
  parseDjSettings,
  startDjQueue,
  ytTrackId,
  type DjAudioFeatures,
  type DjMood,
  type DjSettings,
  type MagicSession,
  type RankedRadioSong,
  readMagicQueueMoods,
  storedDjSettings,
  storedMagicQueueMoods,
  toggleMagicQueueMood,
  DEFAULT_DJ_SETTINGS,
} from "./index.ts";

describe("Magic Queue's Mood setting (#2088)", () => {
  test("starts with no mood, and each mood toggles on its own, in the order picked", () => {
    const none = readMagicQueueMoods(null);
    assert.deepEqual(none, []);
    const relaxing = toggleMagicQueueMood(none, "relaxing");
    const both = toggleMagicQueueMood(relaxing, "energetic");
    assert.deepEqual(both, ["relaxing", "energetic"]);
    assert.deepEqual(toggleMagicQueueMood(both, "relaxing"), ["energetic"]);
    assert.deepEqual(toggleMagicQueueMood(toggleMagicQueueMood(both, "relaxing"), "energetic"), []);
  });

  test("keeps the moods picked, and nothing once all are cleared", () => {
    assert.deepEqual(readMagicQueueMoods(storedMagicQueueMoods(["upbeat", "relaxing"])), [
      "upbeat",
      "relaxing",
    ]);
    assert.equal(storedMagicQueueMoods([]), null);
  });

  test("reads unknown or repeated moods out of what was kept", () => {
    assert.deepEqual(readMagicQueueMoods('{"moods":["upbeat","sad","upbeat"]}'), ["upbeat"]);
    assert.deepEqual(readMagicQueueMoods("not json"), []);
  });

  test("is kept apart from DJ's moods", () => {
    const dj = storedDjSettings({ ...DEFAULT_DJ_SETTINGS, mood: ["energetic"] });
    const magic = storedMagicQueueMoods(["relaxing"]);
    assert.deepEqual(parseDjSettings(JSON.parse(dj)).mood, ["energetic"]);
    assert.deepEqual(readMagicQueueMoods(magic), ["relaxing"]);
  });
});

/** A ranked stream song by Picked, named [videoId]. */
const ranked = (videoId: string): RankedRadioSong => ({
  trackId: ytTrackId(videoId),
  artists: [magicArtistKey("Picked")],
  genre: null,
  style: null,
  source: "stream",
  song: {
    videoId,
    title: videoId,
    artists: ["Picked"],
    album: null,
    albumId: null,
    durationMs: 200_000,
    artworkUrl: null,
    explicit: false,
  },
  radio: { id: "artist:picked", position: 0 },
  score: 10,
});

const djSession = (settings: Partial<DjSettings> = {}): MagicSession =>
  startDjQueue([djArtistTile("Picked")!], {
    id: "dj1",
    settings: { ...DEFAULT_DJ_SETTINGS, ...settings },
  })!;

/** A Magic Queue DJ didn't start, over the same artist. */
const { dj: _dj, ...magicSession } = djSession();

const ENERGETIC: DjAudioFeatures = { energy: 0.8, valence: 0.7, acousticness: 0.1, mode: 1 };
const CALM: DjAudioFeatures = { energy: 0.2, valence: 0.6, acousticness: 0.8, mode: 1 };
const SAD: DjAudioFeatures = { energy: 0.2, valence: 0.1, acousticness: 0.8, mode: 0 };

/** One fixed ranked pool: a sad song, two of unknown mood, two energetic and two calm ones. */
const pool = [
  "sad",
  "unknown 1",
  "energetic 1",
  "calm 1",
  "energetic 2",
  "calm 2",
  "unknown 2",
].map(ranked);
const features = new Map([
  ["sad", SAD],
  ["energetic 1", ENERGETIC],
  ["energetic 2", ENERGETIC],
  ["calm 1", CALM],
  ["calm 2", CALM],
]);
const graph = artistGraph({ catalog: [], pages: [], plays: [] });
const sliders = { faithfulness: 3, popularity: 3 } as const;

/** The order a batch of [session] takes [pool] in with Magic Queue's [setting] on. */
const batchOrder = (session: MagicSession, setting: readonly DjMood[]): string[] => {
  const moods = magicSessionMoods(session, setting);
  const { matched, unknown, fits } = djMoodFiltered(pool, moods, features, new Map());
  const varied = djVarietyMoodPools(
    magicVarietySession(session, sliders, moods),
    graph,
    { seed: matched, liked: [] },
    { seed: unknown, liked: [] },
    10,
    fits,
  );
  return [...varied.matched.seed, ...varied.unknown.seed].map((song) => song.song!.videoId);
};

describe("a Magic Queue's batch with Magic Queue's Mood (#2088)", () => {
  test("goes by the setting, while a DJ session keeps its own moods and a Related one has none", () => {
    assert.deepEqual(magicSessionMoods(magicSession, ["upbeat"]), ["upbeat"]);
    assert.deepEqual(magicSessionMoods(djSession({ mood: ["relaxing"] }), ["upbeat"]), [
      "relaxing",
    ]);
    assert.deepEqual(magicSessionMoods(djSession(), ["upbeat"]), []);
    assert.deepEqual(magicSessionMoods({ ...magicSession, faithful: true }, ["upbeat"]), []);
  });

  test("replays one pool with no mood, one, two and none again", () => {
    const today = [
      "sad",
      "unknown 1",
      "energetic 1",
      "calm 1",
      "energetic 2",
      "calm 2",
      "unknown 2",
    ];
    assert.deepEqual(batchOrder(magicSession, []), today);
    // Matches first in taste order, then the songs of unknown mood; off ones leave.
    assert.deepEqual(batchOrder(magicSession, ["energetic"]), [
      "energetic 1",
      "energetic 2",
      "unknown 1",
      "unknown 2",
    ]);
    // Several take turns, in the order picked.
    assert.deepEqual(batchOrder(magicSession, ["relaxing", "energetic"]), [
      "calm 1",
      "energetic 1",
      "calm 2",
      "energetic 2",
      "unknown 1",
      "unknown 2",
    ]);
    assert.deepEqual(batchOrder(magicSession, []), today);
  });

  test("orders the pool as DJ does with the same moods", () => {
    for (const moods of [
      [],
      ["energetic"],
      ["relaxing"],
      ["upbeat"],
      ["upbeat", "relaxing"],
    ] as const)
      assert.deepEqual(
        batchOrder(magicSession, moods),
        batchOrder(djSession({ variety: "medium", mood: moods }), []),
        moods.join(" + "),
      );
  });

  test("never leaves a song out because its mood is unknown", () => {
    for (const moods of [
      ["energetic"],
      ["relaxing"],
      ["upbeat"],
      ["energetic", "upbeat"],
    ] as const) {
      const order = batchOrder(magicSession, moods);
      assert.ok(order.includes("unknown 1") && order.includes("unknown 2"), moods.join(" + "));
    }
  });
});

describe("a Magic Queue's Library stand-in with Magic Queue's Mood (#2088)", () => {
  const session: MagicSession = { ...magicSession, used: ["1"], batches: 1 };
  const state = reduceQueue(EMPTY_QUEUE, {
    type: "play",
    trackIds: ["1"],
    startIndex: 0,
    context: { kind: MAGIC_QUEUE_CONTEXT, id: session.id },
  }).state;
  const song = (trackId: string) => ({
    trackId,
    artists: [magicArtistKey("Picked")],
    genre: null,
    style: null,
  });
  const library = [song("unknown"), song("sad"), song("energetic")];
  const moodFeatures = new Map([
    ["sad", SAD],
    ["energetic", ENERGETIC],
  ]);
  const standIn = (moods: readonly DjMood[]) =>
    magicStandIn(session, state, library, { picking: true, moodFeatures, moods })?.trackIds;

  test("leads with the songs the moods match, then those of unknown mood", () => {
    assert.deepEqual(standIn(["energetic"]), ["energetic", "unknown"]);
  });

  test("with no mood, stands in as before", () => {
    assert.deepEqual(standIn([]), ["unknown", "sad"]);
  });
});
