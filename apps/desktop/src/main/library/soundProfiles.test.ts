import assert from "node:assert/strict";
import { test } from "node:test";
import { sql } from "drizzle-orm";
import { openTestDatabase } from "@wave/client/testing";
import { creditSplits } from "@wave/client/db/credits";
import { addCandidates, selectCandidateCatalog } from "@wave/client/db/candidateCatalog";
import { saveBatch } from "@wave/client/db/save";
import {
  pendingDjLibraryMoodSongs,
  selectDjLibraryMoodFeatures,
} from "@wave/client/db/djLibraryMoodFeatures";
import { selectDjMoodFeatures } from "@wave/client/db/djMoodFeatures";
import { normalizeTrack } from "@wave/core";
import { createSoundWorker } from "./soundProfiles.ts";

const song = {
  videoId: "video",
  title: "Song",
  artists: ["Artist"],
  durationMs: 123000,
  album: null,
  albumId: null,
  artworkUrl: null,
  explicit: false,
};
const code = "USRC17607839";
const features = { energy: 0.9, valence: 0.8, acousticness: 0.1, mode: 1 };
const library = async (codes = [code]) => {
  const db = await openTestDatabase();
  db.run(sql`CREATE TABLE desktop_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)`);
  saveBatch(
    db,
    creditSplits(),
    codes.map((isrc, n) => ({
      ...normalizeTrack({
        path: "/Music/" + n + ".mp3",
        title: n ? "Song" + n : "Song",
        artist: "Artist",
        durationMs: 123000,
      }),
      sizeBytes: 1000,
      modifiedAt: 1,
      sampleRate: null,
      bitrateKbps: null,
      artworkHash: null,
      hasLyrics: false,
      explicit: "unknown" as const,
      isrc,
    })),
    [],
    [],
    1000,
  );
  db.run(sql`UPDATE tracks SET video_id='video' WHERE title='Song'`);
  return db;
};

test("playback never refreshes a sighting, inserts a candidate or prunes radio evidence", async () => {
  const db = await library();
  addCandidates(db, { songs: [song, { ...song, videoId: "old" }], seeds: ["Seed"] }, 1);
  const before = selectCandidateCatalog(db);
  await createSoundWorker({
    db,
    enabled: () => true,
    fetch: async () => Response.json({ content: [{ isrc: code, ...features }] }),
  }).run({ songs: [song, { ...song, videoId: "new" }] });
  assert.deepEqual(selectCandidateCatalog(db), before);
  assert.deepEqual(selectDjMoodFeatures(db, ["video"]).get("video"), features);
});

test("a cold stream and its download share one request and remain available after worker restart", async () => {
  const db = await library();
  const requests: string[] = [];
  const ports = {
    db,
    enabled: () => true,
    fetch: async (url: string) => {
      requests.push(url);
      return Response.json({ content: [{ isrc: code, ...features }] });
    },
  };
  const worker = createSoundWorker(ports);
  await Promise.all([worker.run({ songs: [song] }), worker.run({ songs: [song] })]);
  worker.stop();
  await createSoundWorker(ports).run();
  assert.deepEqual(requests, ["https://api.reccobeats.com/v1/audio-features?ids=" + code]);
  assert.deepEqual([...selectDjLibraryMoodFeatures(db).values()], [features]);
  assert.deepEqual(selectDjMoodFeatures(db, ["video"]).get("video"), features);
});

test("a verified stream retries without its download, while a bare id and a new edition stay unknown", async () => {
  const db = await library();
  const requests: string[] = [];
  let now = 1;
  const ports = {
    db,
    now: () => now,
    enabled: () => true,
    fetch: async (url: string) => {
      requests.push(url);
      if (requests.length === 1) throw Error("unavailable");
      return Response.json({ content: [{ isrc: code, ...features }] });
    },
  };
  await createSoundWorker(ports).run({ songs: [song] });
  db.run(sql`DELETE FROM tracks`);
  now += 6 * 3600000;
  await createSoundWorker(ports).run({ songs: [song, { ...song, videoId: "bare" }] });
  assert.deepEqual(
    requests,
    Array(2).fill("https://api.reccobeats.com/v1/audio-features?ids=" + code),
  );
  assert.deepEqual([...selectDjMoodFeatures(db, ["bare", "video"])], [["video", features]]);
  await createSoundWorker(ports).run({ songs: [{ ...song, title: "Song (Live)" }] });
  assert.equal(selectDjMoodFeatures(db, ["video"]).size, 0);
  assert.equal(requests.length, 2);
  assert.deepEqual(selectCandidateCatalog(db), []);
});

test("requested recordings lead a full page, older work advances and transient failures back off", async () => {
  const codes = Array.from({ length: 45 }, (_, n) => "USRC1" + String(7607800 + n));
  const db = await library(codes);
  const pages: string[][] = [];
  const worker = createSoundWorker({
    db,
    enabled: () => true,
    now: () => 1000,
    fetch: async (url) => {
      const ids = new URL(url).searchParams.get("ids")!.split(",");
      pages.push(ids);
      if (pages.length === 2) throw Error("unavailable");
      return Response.json({ content: ids.map((isrc) => ({ isrc, ...features })) });
    },
  });
  await worker.run({ paths: codes.slice(5).map((_, n) => "/Music/" + (n + 5) + ".mp3") });
  assert.deepEqual(pages[0]?.slice(0, 4), [codes[5], codes[6], codes[7], codes[0]]);
  assert.equal(new Set(pages.flat()).size, 45);
  assert.equal(pages.flat().length, 45);
  assert.equal(pendingDjLibraryMoodSongs(db, 0, 1000).length, 0);
  assert.equal(pendingDjLibraryMoodSongs(db, 0, 1000 + 6 * 3600000).length, 5);
});

test("a rejected query is isolated, other codes finish and the rejection retries as a failure", async () => {
  const good = "GBAYE0601498";
  const db = await library([code, good]);
  let now = 1000;
  const worker = createSoundWorker({
    db,
    enabled: () => true,
    now: () => now,
    fetch: async (url) => {
      if (url.includes(code)) return new Response(null, { status: 400 });
      return Response.json({ content: [{ isrc: good, ...features }] });
    },
  });
  await worker.run();
  assert.deepEqual([...selectDjLibraryMoodFeatures(db).values()], [features]);
  now += 6 * 3600000;
  assert.deepEqual(
    pendingDjLibraryMoodSongs(db, 0, now).map((s) => s.isrc),
    [code],
  );
});

test("a throttle inside a rejected page stops splitting and leaves the interrupted page due", async () => {
  const db = await library([code, "GBAYE0601498", "GBAYE0601499"]);
  let requests = 0;
  const ports = {
    db,
    enabled: () => true,
    now: () => 1000,
    fetch: async () => {
      requests++;
      if (requests === 2) return Response.json({ content: [{ isrc: code, ...features }] });
      return new Response(null, {
        status: requests === 1 ? 400 : 429,
        headers: { "Retry-After": "90" },
      });
    },
  };
  await createSoundWorker(ports).run();
  await createSoundWorker(ports).run();
  assert.equal(requests, 3);
  assert.equal(pendingDjLibraryMoodSongs(db, 0, 1000).length, 3);
});

test("Retry-After survives restart without turning a throttled page into a miss", async () => {
  const db = await library();
  let now = 1000;
  let requests = 0;
  const ports = {
    db,
    enabled: () => true,
    now: () => now,
    fetch: async () => {
      requests++;
      return new Response(null, { status: 429, headers: { "Retry-After": "90" } });
    },
  };
  await createSoundWorker(ports).run();
  now += 89000;
  await createSoundWorker(ports).run();
  assert.equal(requests, 1);
  now += 1000;
  await createSoundWorker(ports).run();
  assert.equal(requests, 2);
});

test("disabled, stopped and superseded requests cannot publish a late response", async () => {
  for (const reason of ["offline", "stop", "edit", "cancel"]) {
    const db = await library();
    let enabled = true;
    let calls = 0;
    const worker = createSoundWorker({
      db,
      enabled: () => enabled,
      fetch: async () => {
        calls++;
        if (reason === "offline") enabled = false;
        if (reason === "stop") worker.stop();
        if (reason === "cancel") worker.cancel();
        if (reason === "edit") db.run(sql`UPDATE tracks SET title='Song (Live)',isrc=NULL`);
        return Response.json({ content: [{ isrc: code, ...features }] });
      },
    });
    await worker.run();
    assert.equal(calls, 1);
    assert.equal(selectDjLibraryMoodFeatures(db).size, 0);
    if (reason !== "edit") assert.equal(pendingDjLibraryMoodSongs(db, 0, Date.now()).length, 1);
  }
});
