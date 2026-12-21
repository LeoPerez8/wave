import { test } from "node:test";
import assert from "node:assert/strict";
import { compareHealthGenres, replayHealthGenres } from "./healthCoverage.ts";

test("count a gap once across overlapping sources and never count replacements as coverage", () => {
  const result = compareHealthGenres([
    { existing: "Rock", local: "Hard Rock", apple: null, deezer: null, revisedApple: null },
    { existing: "Rock", local: "Metal", apple: null, deezer: null, revisedApple: null },
    { existing: "Rap/Hip Hop", local: "Hip-Hop", apple: null, deezer: null, revisedApple: null },
    { existing: "Pop", local: "Pop", apple: null, deezer: null, revisedApple: null },
    { existing: null, local: null, apple: "Pop", deezer: "Rock", revisedApple: "Pop" },
    { existing: null, local: null, apple: null, deezer: null, revisedApple: "Jazz" },
    { existing: null, local: null, apple: null, deezer: null, revisedApple: null },
  ]);
  assert.equal(result.total, 7);
  assert.equal(result.initial.covered, 4);
  assert.equal(result.deezer.covered, 5);
  assert.equal(result.shipped.covered, 5);
  assert.equal(result.revised.covered, 6);
  assert.equal(result.revised.remaining, 1);
  assert.equal(result.revised.gainPoints, 28.57);
  assert.equal(result.revised.overlap, 1);
  assert.equal(result.revised.onlyApple, 1);
  assert.equal(result.revised.onlyDeezer, 0);
  assert.deepEqual(result.existing, {
    unchanged: 1,
    spelling: 1,
    narrower: 1,
    crossFamily: 1,
    other: 0,
  });
});

const blank = {
  title: "Echo",
  artist: "Band",
  durationMs: 190000,
  album: "Motion",
  genre: null,
  year: 2019,
  trackNumber: 2,
  discNumber: 1,
};
const captured = { i: 0, local: null, apple: null };
const input = {
  original: [blank],
  snapshot: [blank],
  baseline: [captured],
  deezer: [{ i: 0, genre: null }],
  queries: [],
  editions: [],
};

test("reject misaligned samples, duplicate attempts and missing gap answers", () => {
  assert.throws(() => replayHealthGenres({ ...input, baseline: [{ ...captured, i: 1 }] }));
  assert.throws(() => replayHealthGenres({ ...input, deezer: [] }));
  const attempt = { i: 0, n: 0, tracks: [] };
  assert.throws(() => replayHealthGenres({ ...input, queries: [attempt, attempt] }));
});

test("do not count a later answer after a conflict or a version mismatch", () => {
  const hit = {
    title: "Echo",
    credit: "Band",
    album: "Motion",
    durationMs: 190000,
    trackId: 1,
    genreName: "Rock",
  };
  const row = { ...blank, title: "Echo (Official Video)" };
  const queries = [
    { i: 0, n: 0, tracks: [hit, { ...hit, genreName: "Pop", trackId: 2 }] },
    { i: 0, n: 1, tracks: [hit] },
  ];
  const conflict = replayHealthGenres({ ...input, snapshot: [row], original: [row], queries });
  assert.equal(conflict.revised.added, 0);
  assert.equal(conflict.extraRequests, 0);
  const remix = replayHealthGenres({
    ...input,
    queries: [{ i: 0, n: 0, tracks: [{ ...hit, title: "Echo (Remix)" }] }],
  });
  assert.equal(remix.revised.added, 0);
});
test("an out-of-order or incomplete capture cannot turn an unverified track into a fill", () => {
  const hit = {
    title: "Echo",
    credit: "Band",
    album: "Motion",
    durationMs: 190000,
    trackId: 1,
    genreName: "Rock",
  };
  assert.throws(() => replayHealthGenres({ ...input, queries: [{ i: 0, n: 2, tracks: [hit] }] }));
  assert.throws(() =>
    replayHealthGenres({
      ...input,
      queries: [{ i: 0, n: 0, tracks: [hit] }],
      snapshot: [{ ...blank, title: "Other" }],
      original: [blank],
    }),
  );
});
