import assert from "node:assert/strict";
import test from "node:test";

import {
  uniqueFallback,
  uniqueDeezerCode,
  saveMoodPage,
  djMoodPageWrites,
  type DjMoodPagePorts,
} from "./djMoodPage.ts";

const song = (videoId: string) => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Artist"],
  durationMs: 200_000,
});

const features = { energy: 0.7, valence: 0.6, acousticness: 0.2, mode: 1 };

const ports = (overrides: Partial<DjMoodPagePorts> = {}): DjMoodPagePorts => ({
  enabled: () => true,
  turn: async () => {},
  deezerIsrc: async ({ videoId }) => `USABC000000${videoId === "a" ? 1 : 2}`,
  searchFallback: async () => null,
  featureRows: async (ids) => ids.map((isrc) => ({ isrc, ...features })),
  now: () => 50,
  ...overrides,
});

test("a paused save leaves the rest of the DJ page pending for a later pass", async () => {
  const writes = await djMoodPageWrites(
    { songs: [], unreadable: Array.from({ length: 40 }, (_, index) => String(index)), last: "39" },
    ports(),
  );
  assert.ok(writes);
  let turns = 0;
  const saved: string[] = [];
  await saveMoodPage(writes, {
    turn: async () => {
      turns++;
    },
    enabled: () => turns < 3,
    save: async (batch) => {
      saved.push(...batch.map((row) => row.videoId));
    },
  });
  assert.equal(turns, 3);
  assert.ok(saved.length > 0 && saved.length < writes.length);
  assert.deepEqual(
    saved,
    writes.slice(0, saved.length).map((row) => row.videoId),
  );
});

test("every song of a page is saved: found, missed or failed", async () => {
  const writes = await djMoodPageWrites(
    { songs: [song("a"), song("b"), song("c")], unreadable: ["d"], last: "d" },
    ports({
      deezerIsrc: async ({ videoId }) => {
        if (videoId === "c") throw new Error("Deezer HTTP 503");
        return videoId === "a" ? "USABC0000001" : null;
      },
    }),
  );
  assert.deepEqual(writes, [
    { videoId: "a", isrc: "USABC0000001", features, checkedAt: 50 },
    { videoId: "b", isrc: null, features: null, checkedAt: 50 },
    { videoId: "c", isrc: null, features: null, checkedAt: 50, failed: true },
    { videoId: "d", isrc: null, features: null, checkedAt: 50 },
  ]);
});

test("an answer the page can't read fails the page's songs instead of leaving them due (#1449)", async () => {
  // Left unsaved, the songs came back on every pass the catalog started, about every 33 s.
  const writes = await djMoodPageWrites(
    { songs: [song("a"), song("b")], unreadable: [], last: "b" },
    ports({ featureRows: async () => [null as never] }),
  );
  assert.deepEqual(
    writes?.map(({ videoId, failed }) => ({ videoId, failed })),
    [
      { videoId: "a", failed: true },
      { videoId: "b", failed: true },
    ],
  );
});

test("a page the lookup stopped on (app left, offline) saves nothing", async () => {
  let on = true;
  const writes = await djMoodPageWrites(
    { songs: [song("a"), song("b")], unreadable: [], last: "b" },
    ports({
      enabled: () => on,
      deezerIsrc: async () => {
        on = false;
        return "USABC0000001";
      },
    }),
  );
  assert.equal(writes, null);
});

test("each song's Deezer read and fallback search waits for its own free turn", async () => {
  const turns: string[] = [];
  await djMoodPageWrites(
    { songs: [song("a"), song("b")], unreadable: [], last: "b" },
    ports({
      turn: async (step) => {
        turns.push(step);
      },
      deezerIsrc: async ({ videoId }) => (videoId === "a" ? "USABC0000001" : null),
    }),
  );
  assert.deepEqual(turns, ["ISRCs", "ISRCs", "search fallback"]);
});

test("a fallback cannot supply a different recording's features under the Deezer code", async () => {
  const writes = await djMoodPageWrites(
    { songs: [song("a")], unreadable: [], last: "a" },
    ports({
      searchFallback: async () => ({ id: "track", isrc: "USABC0000001" }),
      featureRows: async (ids) =>
        ids.includes("track") ? [{ id: ids[0], isrc: "USABC0000002", ...features }] : [],
    }),
  );
  assert.equal(writes?.[0]?.features, null);
});

test("only one exact title, full credit and known close duration identifies a stream", () => {
  const a = song("a");
  const row = { id: "one", trackTitle: a.title, artists: [{ name: "Artist" }], durationMs: 201000 };
  assert.deepEqual(uniqueFallback(a, { content: [row] }), { id: "one", isrc: null });
  for (const content of [
    [row, { ...row, id: "two" }],
    [{ ...row, durationMs: null }],
    [{ ...row, durationMs: 204000 }],
    [{ ...row, artists: [...row.artists, { name: "Guest" }] }],
    [{ ...row, trackTitle: a.title + " (Live)" }],
  ])
    assert.equal(uniqueFallback(a, { content }), null);
  assert.equal(uniqueFallback({ ...a, durationMs: null }, { content: [row] }), null);
  const track = {
    id: 1,
    title: a.title,
    artist: { name: "Artist" },
    duration: 201,
    isrc: "USABC0000001",
  };
  assert.equal(uniqueDeezerCode(a, { data: [track] }), track.isrc);
  assert.equal(
    uniqueDeezerCode(a, { data: [track, { ...track, id: 2, isrc: "USABC0000002" }] }),
    null,
  );
  assert.equal(uniqueDeezerCode(a, { data: [{ ...track, duration: 0 }] }), null);
});

test("a stream retains valid dimensions without mode, including a verified fallback", async () => {
  const writes = await djMoodPageWrites(
    { songs: [song("a"), song("b")], unreadable: [], last: "b" },
    ports({
      featureRows: async (ids) =>
        ids.includes("track")
          ? [{ id: "track", isrc: "USABC0000002", valence: 0.4 }]
          : [{ isrc: "USABC0000001", energy: 0.6, tempo: 120, valence: -1, mode: 2 }],
      searchFallback: async () => ({ id: "track", isrc: null }),
    }),
  );
  assert.deepEqual(
    writes?.map((w) => w.features),
    [{ energy: 0.6, tempo: 120 }, { valence: 0.4 }],
  );
});
