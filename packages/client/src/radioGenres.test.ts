/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";
import { DEEZER_GENRE_SOURCE, type YtAlbumSong } from "@wave/core";
import {
  createGenreHostQueues,
  createGenreClassifier,
  createRadioGenrePass,
  type GenreSource,
  type RadioGenreProgress,
} from "./genreClassifier.ts";
import { streamGenres } from "./db/streamedGenres.ts";
import { openTestDatabase } from "./db/testDatabase.ts";

const song = (title: string, artist = title): YtAlbumSong => ({
  title,
  videoId: title,
  artists: [artist],
  album: "Radio",
  albumId: null,
  artworkUrl: null,
  durationMs: 180000,
  explicit: false,
});

const setup = async (lookup: (title: string) => Promise<void> = async () => {}) => {
  const db = await openTestDatabase();
  const asked: string[] = [];
  const source: GenreSource = {
    source: DEEZER_GENRE_SOURCE,
    host: "test",
    ask: async (recording, request, now) => {
      await request(async () => {
        asked.push(recording.title);
        await lookup(recording.title);
      });
      return {
        source: "deezer",
        version: DEEZER_GENRE_SOURCE.version,
        checkedAt: now,
        finding: { albumId: 1, albumGenres: ["Rock"], artistAlbumGenres: [] },
      };
    },
  };
  const queues = createGenreHostQueues({ gapMs: { test: 0 } });
  const pass = createRadioGenrePass(db, { sources: [source], queues });
  const events: RadioGenreProgress[] = [];
  const options = {
    opening: [song("Seed"), song("First"), song("Second")],
    reserve: [song("Second"), song("Late")],
    enabled: () => true,
    signal: new AbortController().signal,
    turn: async () => {},
    progress: (p: RadioGenreProgress) => {
      events.push(p);
    },
  };
  return {
    db,
    pass,
    options,
    events,
    asked,
    classifier: createGenreClassifier({ db, sources: [source], queues }),
  };
};

test("the opening is checked before the reserve, and a second visit uses the same stored hints", async () => {
  const { db, pass, options, events, asked } = await setup();
  const checked: string[] = [];
  const result = await pass({
    ...options,
    progress: (update, videoId) => {
      options.progress(update);
      if (videoId) checked.push(videoId);
    },
  });
  assert.deepEqual(checked, ["Seed", "First", "Second", "Late"]);
  assert.deepEqual(asked, ["Seed", "First", "Second", "Late"]);
  assert.deepEqual(
    events.map((p) => [p.checked, p.openingDone]),
    [
      [1, false],
      [2, false],
      [3, true],
      [4, true],
    ],
  );
  assert.deepEqual(result, { checked: 4, total: 4, openingDone: true, requests: 4, failed: 0 });
  assert.deepEqual(streamGenres(db, ["Late"]).get("Late"), { genres: null, genreHints: ["Rock"] });
  assert.equal((await pass(options)).requests, 0);
  assert.equal(asked.length, 4);
});

test("overlapping radio work shares four slots and never starts two songs by the same lead together", async () => {
  const { pass, options, asked } = await setup();
  let release!: () => void;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  let turns = 0;
  const turn = async () => {
    turns++;
    if (turns > 2) await gate;
  };
  const first = pass({
    ...options,
    opening: [song("A", "Lead"), song("B", "Lead"), song("C")],
    reserve: [],
    turn,
  });
  const second = pass({
    ...options,
    opening: [song("A", "Lead"), song("D"), song("E"), song("F")],
    reserve: [],
    turn,
  });
  await new Promise<void>((done) => setImmediate(done));
  const initial = turns;
  release();
  await Promise.all([first, second]);
  assert.equal(initial, 6);
  assert.deepEqual(asked.slice(0, 4), ["A", "C", "D", "E"]);
  assert.equal(asked.filter((t) => t === "A").length, 1);
  assert.ok(asked.includes("B") && asked.includes("F"));
});

test("cancelling while queued suppresses later requests and progress without penalizing the host", async () => {
  const controller = new AbortController();
  const { pass, options, asked, events } = await setup(async () => controller.abort());
  await pass({ ...options, signal: controller.signal });
  assert.deepEqual(asked, ["Seed"]);
  assert.deepEqual(events, []);
  await pass(options);
  assert.deepEqual(asked, ["Seed", "First", "Second", "Late"]);
});

test("fresh results take one local read turn and no network, disabled work does not run", async () => {
  const { pass, options, asked } = await setup();
  const off = await pass({ ...options, enabled: () => false });
  assert.equal(off.checked, 0);
  assert.equal(asked.length, 0);
  await pass(options);
  let turns = 0;
  const result = await pass({
    ...options,
    turn: async () => {
      turns++;
    },
  });
  assert.equal(result.checked, 4);
  assert.equal(turns, 1);
});

test("failed lookups leave a retryable decision and preserve the device retry interval", async () => {
  const { pass, options, asked } = await setup(async () => {
    throw new Error("offline");
  });
  const single = { ...options, opening: [song("Seed")], reserve: [] };
  assert.deepEqual(await pass(single), {
    checked: 1,
    total: 1,
    openingDone: true,
    requests: 1,
    failed: 1,
  });
  assert.equal((await pass(single)).requests, 0);
  assert.deepEqual(asked, ["Seed"]);
});
test("a counted stream being classified already supplies the radio without a second lookup", async () => {
  let release!: () => void;
  const gate = new Promise<void>((done) => {
    release = done;
  });
  const { options, pass, classifier, asked } = await setup(async () => gate);
  const counted = classifier.classify({
    copy: "video:Seed",
    recording: { title: "Seed", credit: "Seed", album: "Radio", durationMs: 180000 },
  });
  const checking = pass({ ...options, opening: [song("Seed")], reserve: [] });
  await new Promise<void>((done) => setImmediate(done));
  release();
  await Promise.all([counted, checking]);
  assert.deepEqual(asked, ["Seed"]);
});
