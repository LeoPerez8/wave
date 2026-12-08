import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  ORBIT_SUMMARY_MAX_BYTES,
  magicArtistKey,
  orbitSummary,
  orbitTaste,
  parseOrbitSummary,
  recordingKey,
  ytTrackId,
  type OrbitSongSource,
  type OrbitSummaryInput,
  type TasteProfile,
} from "./index.ts";

const NOW = 1_800_000_000_000;

const NO_TASTE: TasteProfile = { at: NOW, songs: new Map(), artists: new Map(), genres: new Map() };

const orbitSong = (n: number, videoId: string | null = null): OrbitSongSource => ({
  title: `Song ${n}`,
  credit: `Artist ${n}`,
  album: `Album ${n}`,
  albumArtist: `Artist ${n}`,
  discNumber: 1,
  trackNumber: n,
  durationMs: 200_000 + n,
  videoId,
});

const NINE = Array.from({ length: 9 }, (_, n) => orbitSong(n + 1));

const input = (over: Partial<OrbitSummaryInput> = {}): OrbitSummaryInput => ({
  at: NOW,
  orbit: NINE,
  taste: NO_TASTE,
  dislikes: [],
  librarySong: () => undefined,
  ...over,
});

const many = (count: number, prefix: string) =>
  new Map(Array.from({ length: count }, (_, n) => [`${prefix}${n}`, n % 2 === 0 ? n : -n]));
const long = (n: number) => `${"long recording key ".repeat(10)}${n}`;
const scores = (count: number) => Array.from({ length: count }, (_, n) => [`k${n}`, 1]);
const keys = (count: number) => Array.from({ length: count }, (_, n) => `k${n}`);

describe("An orbit summary", () => {
  test("is none without an orbit", () => {
    assert.equal(orbitSummary(input({ orbit: [] })), null);
    assert.equal(orbitSummary(input({ orbit: NINE.slice(0, 8) })), null);
  });

  test("holds the orbit's 9 songs in order, each by its recording key, without Library ids", () => {
    const summary = orbitSummary(input({ orbit: [orbitSong(1, "vid1"), ...NINE.slice(1)] }));
    assert.equal(summary?.at, NOW);
    assert.equal(summary?.orbit.length, 9);
    assert.deepEqual(summary?.orbit[0], {
      recordingKey: recordingKey(orbitSong(1)),
      videoId: "vid1",
      title: "Song 1",
      credit: "Artist 1",
      album: "Album 1",
      albumArtist: "Artist 1",
      durationMs: 200_001,
    });
    assert.equal(summary?.orbit[8]?.title, "Song 9");
    assert.equal(summary?.orbit[8]?.videoId, null);
  });

  const LIBRARY = new Map([
    ["1", { recordingKey: "key-one", videoId: "v1" }],
    ["2", { recordingKey: "key-two", videoId: null }],
  ]);
  const librarySong = (trackId: string) => LIBRARY.get(trackId);

  test("scores a Library song by its recording key and a streamed one by its video", () => {
    const taste: TasteProfile = {
      at: NOW,
      songs: new Map([
        ["1", 3],
        ["2", -1],
        [ytTrackId("streamed"), 2],
        ["99", 5],
      ]),
      artists: new Map([[magicArtistKey("Björk"), 4]]),
      genres: new Map([["rock", 1.5]]),
    };
    const summary = orbitSummary(input({ taste, librarySong }));
    // Strongest first, whichever way; a song the Library lacks has no key to go by.
    assert.deepEqual(summary?.taste.songs, [
      ["key-one", 3],
      [ytTrackId("streamed"), 2],
      ["key-two", -1],
    ]);
    assert.deepEqual(summary?.taste.artists, [[magicArtistKey("Björk"), 4]]);
    assert.deepEqual(summary?.taste.genres, [["rock", 1.5]]);
  });

  test("keeps the 300 strongest songs, the 200 strongest artists and every genre family", () => {
    const taste: TasteProfile = {
      at: NOW,
      songs: many(400, "yt:v"),
      artists: many(250, "artist "),
      genres: many(60, "genre "),
    };
    const summary = orbitSummary(input({ taste }));
    assert.equal(summary?.taste.songs.length, 300);
    assert.equal(summary?.taste.songs[0]?.[0], "yt:v399");
    assert.ok(!summary?.taste.songs.some(([key]) => key === "yt:v99"));
    assert.equal(summary?.taste.artists.length, 200);
    assert.equal(summary?.taste.artists[0]?.[0], "artist 249");
    assert.equal(summary?.taste.genres.length, 59);
  });

  test("names a dislike by its video when known, else by its recording key", () => {
    const summary = orbitSummary(
      input({
        librarySong,
        dislikes: [
          { key: "2", dislikedAt: NOW - 3 },
          { key: ytTrackId("gone"), dislikedAt: NOW - 1 },
          { key: "1", dislikedAt: NOW - 2 },
          { key: "99", dislikedAt: NOW },
        ],
      }),
    );
    // The most recent first; a Library song this phone lacks has no key to go by.
    assert.deepEqual(summary?.disliked, [ytTrackId("gone"), ytTrackId("v1"), "key-two"]);
  });

  test("keeps the 500 most recent dislikes", () => {
    const dislikes = Array.from({ length: 600 }, (_, n) => ({
      key: ytTrackId(`v${n}`),
      dislikedAt: NOW - 600 + n,
    }));
    const summary = orbitSummary(input({ dislikes }));
    assert.equal(summary?.disliked.length, 500);
    assert.equal(summary?.disliked[0], ytTrackId("v599"));
    assert.ok(!summary?.disliked.includes(ytTrackId("v99")));
  });

  test("stays under 64 KiB as JSON, giving up the weakest songs and the oldest dislikes first", () => {
    const library = new Map(
      Array.from({ length: 800 }, (_, n) => [String(n), { recordingKey: long(n), videoId: null }]),
    );
    const summary = orbitSummary(
      input({
        librarySong: (trackId) => library.get(trackId),
        taste: {
          ...NO_TASTE,
          songs: new Map(Array.from({ length: 300 }, (_, n) => [String(n), n + 1])),
        },
        dislikes: Array.from({ length: 500 }, (_, n) => ({ key: String(300 + n), dislikedAt: n })),
      }),
    );
    const bytes = new TextEncoder().encode(JSON.stringify(summary)).length;
    assert.ok(bytes <= ORBIT_SUMMARY_MAX_BYTES, `${bytes} bytes`);
    assert.equal(ORBIT_SUMMARY_MAX_BYTES, 64 * 1024);
    assert.equal(summary?.orbit.length, 9);
    assert.equal(summary?.taste.songs[0]?.[0], long(299));
    assert.ok(!summary?.taste.songs.some(([key]) => key === long(0)));
    assert.equal(summary?.disliked[0], long(799));
    assert.ok(!summary?.disliked.includes(long(300)));
  });
});

/** [built] as the service takes it back, through JSON. */
const checked = (built: unknown) => parseOrbitSummary(JSON.parse(JSON.stringify(built)));

/** A song whose keys and text take 3 bytes a character, as long as a summary lets them. */
const wide = (n: number): OrbitSongSource => ({
  ...orbitSong(n, "€".repeat(1000)),
  recordingKey: `${n}${"€".repeat(999)}`,
  title: "€".repeat(200),
  credit: "€".repeat(200),
  album: "€".repeat(200),
  albumArtist: "€".repeat(200),
});

describe("An orbit summary built from awkward input", () => {
  test("holds only what the check takes, so the service never refuses it", () => {
    const awkward: OrbitSongSource[] = [
      { ...orbitSong(1), recordingKey: "" },
      { ...orbitSong(2), recordingKey: "k".repeat(1001) },
      orbitSong(3, ""),
      orbitSong(4, "v".repeat(1001)),
      { ...orbitSong(5), durationMs: -1 },
      { ...orbitSong(6), durationMs: Number.NaN },
      ...NINE.slice(6),
      orbitSong(10),
      orbitSong(11),
    ];
    const library = new Map([
      ["1", { recordingKey: "", videoId: null }],
      ["2", { recordingKey: "kept 2", videoId: "" }],
      ["3", { recordingKey: "kept 3", videoId: "v".repeat(1001) }],
    ]);
    const built = orbitSummary(
      input({
        orbit: awkward,
        librarySong: (trackId) => library.get(trackId),
        taste: {
          ...NO_TASTE,
          songs: new Map([
            ["1", 1],
            ["2", 2],
          ]),
          artists: new Map([
            ["", 3],
            ["air", 1],
          ]),
          genres: new Map([
            ["", 1],
            ["rock", 2],
          ]),
        },
        dislikes: [
          { key: "1", dislikedAt: 3 },
          { key: "2", dislikedAt: 2 },
          { key: "3", dislikedAt: 1 },
        ],
      }),
    );
    assert.ok(built !== null);
    assert.deepEqual(checked(built), built);
    // A song without a key the check takes gives its place to the next one.
    assert.deepEqual(
      built.orbit.map((song) => song.title),
      [3, 4, 5, 6, 7, 8, 9, 10, 11].map((n) => `Song ${n}`),
    );
    // A video or length the check doesn't take is left unknown.
    assert.deepEqual(
      built.orbit.slice(0, 4).map((song) => [song.videoId, song.durationMs]),
      [
        [null, 200_003],
        [null, 200_004],
        [null, null],
        [null, null],
      ],
    );
    assert.deepEqual(built.taste, {
      songs: [["kept 2", 2]],
      artists: [["air", 1]],
      genres: [["rock", 2]],
    });
    assert.deepEqual(built.disliked, ["kept 2", "kept 3"]);
  });

  test("is none when even its orbit can't fit in 64 KiB", () => {
    const built = orbitSummary(input({ orbit: Array.from({ length: 9 }, (_, n) => wide(n)) }));
    assert.ok(built === null);
  });
});

describe("Checking an orbit summary", () => {
  const taste: TasteProfile = {
    at: NOW,
    songs: new Map([[ytTrackId("a"), 2]]),
    artists: new Map([[magicArtistKey("Björk"), 4]]),
    genres: new Map([["rock", -1]]),
  };
  const summary = orbitSummary(
    input({ taste, dislikes: [{ key: ytTrackId("b"), dislikedAt: NOW }] }),
  )!;

  test("takes back a summary as built, through JSON", () => {
    assert.deepEqual(parseOrbitSummary(JSON.parse(JSON.stringify(summary))), summary);
  });

  test("leaves out what a summary doesn't hold", () => {
    const extra = {
      ...summary,
      owner: "someone",
      orbit: summary.orbit.map((song) => ({ ...song, id: 7 })),
    };
    assert.deepEqual(parseOrbitSummary(extra), summary);
  });

  test("refuses what isn't a summary, or goes past its caps", () => {
    const refused: unknown[] = [
      null,
      "summary",
      [],
      { ...summary, at: "now" },
      { ...summary, at: Number.NaN },
      { ...summary, orbit: summary.orbit.slice(0, 8) },
      { ...summary, orbit: [...summary.orbit, summary.orbit[0]] },
      { ...summary, orbit: summary.orbit.map((song) => ({ ...song, recordingKey: "" })) },
      { ...summary, orbit: summary.orbit.map((song) => ({ ...song, title: 3 })) },
      { ...summary, orbit: summary.orbit.map((song) => ({ ...song, videoId: undefined })) },
      { ...summary, orbit: summary.orbit.map((song) => ({ ...song, durationMs: -1 })) },
      { ...summary, orbit: summary.orbit.map((song) => ({ ...song, album: "x".repeat(201) })) },
      { ...summary, taste: undefined },
      { ...summary, taste: { ...summary.taste, songs: scores(301) } },
      { ...summary, taste: { ...summary.taste, artists: scores(201) } },
      { ...summary, taste: { ...summary.taste, songs: [["k", "1"]] } },
      { ...summary, taste: { ...summary.taste, songs: [["k", 1, 2]] } },
      {
        ...summary,
        taste: {
          ...summary.taste,
          songs: [
            ["k", 1],
            ["k", 2],
          ],
        },
      },
      { ...summary, taste: { ...summary.taste, genres: [["k".repeat(1001), 1]] } },
      { ...summary, disliked: keys(501) },
      { ...summary, disliked: [7] },
      { ...summary, disliked: [""] },
      // Over 64 KiB, however it got there.
      {
        ...summary,
        taste: {
          ...summary.taste,
          genres: Array.from({ length: 100 }, (_, n) => [`${n}${"g".repeat(900)}`, 1]),
        },
      },
    ];
    for (const value of refused)
      assert.equal(parseOrbitSummary(value), null, JSON.stringify(value)?.slice(0, 200));
  });
});

describe("An orbit's taste on this phone", () => {
  const summary = {
    ...orbitSummary(input())!,
    at: NOW - 5,
    taste: {
      songs: [
        ["here", 3],
        ["not here", 2],
        [ytTrackId("streamed"), -1],
      ],
      artists: [[magicArtistKey("Björk"), 4]],
      genres: [["rock", 1.5]],
    },
  } as const;
  const ids = new Map<string, number>([["here", 42]]);

  test("scores this Library's songs by their ids and streamed songs by their videos", () => {
    const taste = orbitTaste(summary, (key) => ids.get(key));
    assert.equal(taste.at, NOW - 5);
    assert.deepEqual(
      [...taste.songs],
      [
        ["42", 3],
        [ytTrackId("streamed"), -1],
      ],
    );
  });

  test("carries the artists and genre families over", () => {
    const taste = orbitTaste(summary, () => undefined);
    assert.deepEqual([...taste.artists], [[magicArtistKey("Björk"), 4]]);
    assert.deepEqual([...taste.genres], [["rock", 1.5]]);
    assert.deepEqual([...taste.songs], [[ytTrackId("streamed"), -1]]);
  });
});
