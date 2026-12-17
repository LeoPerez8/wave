import assert from "node:assert/strict";
import { test } from "node:test";

import { albumDiscHeads, albumDiscSongs, catalogueOf, discHeadText } from "./index.ts";

test("a two-disc album has a head before each disc's first track", () => {
  assert.deepEqual(albumDiscHeads([1, 1, 1, 2, 2]), [
    { disc: 1, at: 0 },
    { disc: 2, at: 3 },
  ]);
});

test("a one-disc album has no heads, tagged or not", () => {
  assert.deepEqual(albumDiscHeads([1, 1, 1]), []);
  assert.deepEqual(albumDiscHeads([null, null]), []);
  assert.deepEqual(albumDiscHeads([null, 1]), []);
  assert.deepEqual(albumDiscHeads([]), []);
});

test("a track with no disc tag is on disc 1", () => {
  assert.deepEqual(albumDiscHeads([null, 2]), [
    { disc: 1, at: 0 },
    { disc: 2, at: 1 },
  ]);
});

test("a streamed song neither leads a disc nor ends one", () => {
  // The release's songs the Library lacks sit among its tracks: undefined, no disc of their own.
  assert.deepEqual(albumDiscHeads([undefined, 1, undefined, 1, 2, undefined]), [
    { disc: 1, at: 1 },
    { disc: 2, at: 4 },
  ]);
  assert.deepEqual(albumDiscHeads([1, undefined, 1]), []);
});

const song = (discNumber: number | null, minutes: number, id: number) => ({
  id,
  discNumber,
  durationMs: minutes * 60_000,
});

test("a disc's songs are its Library tracks in album order, an untagged one on disc 1", () => {
  const tracks = [song(null, 3, 1), song(1, 4, 2), song(2, 5, 3), song(2, 6, 4)];
  assert.deepEqual(
    albumDiscSongs(tracks, 1).map((track) => track.id),
    [1, 2],
  );
  assert.deepEqual(
    albumDiscSongs(tracks, 2).map((track) => track.id),
    [3, 4],
  );
  assert.deepEqual(albumDiscSongs(tracks, 3), []);
});

test("a disc's head reads its number and length, and how TalkBack says them", () => {
  const disc = [song(2, 20, 1), song(2, 26, 2)];
  assert.deepEqual(discHeadText(2, disc, catalogueOf("en").library), {
    line: "Disc 2 · 46 min",
    spoken: "Disc 2, 46 minutes",
    options: "Disc 2 options",
  });
  assert.deepEqual(discHeadText(2, disc, catalogueOf("pt-BR").library), {
    line: "Disco 2 · 46 min",
    spoken: "Disco 2, 46 minutos",
    options: "Opções do disco 2",
  });
});

test("a disc an hour or longer reads in hours and minutes", () => {
  const long = [song(1, 60, 1), song(1, 18, 2)];
  assert.equal(discHeadText(1, long, catalogueOf("en").library).line, "Disc 1 · 1 h 18 min");
  assert.equal(
    discHeadText(1, long, catalogueOf("en").library).spoken,
    "Disc 1, 1 hour 18 minutes",
  );
  assert.equal(
    discHeadText(1, long, catalogueOf("pt-BR").library).spoken,
    "Disco 1, 1 hora e 18 minutos",
  );
  const hour = [song(1, 60, 1)];
  assert.equal(discHeadText(1, hour, catalogueOf("en").library).spoken, "Disc 1, 1 hour");
  assert.equal(
    discHeadText(1, [song(1, 1, 1)], catalogueOf("en").library).spoken,
    "Disc 1, 1 minute",
  );
});

test("a disc of no known length reads only its number", () => {
  assert.deepEqual(discHeadText(3, [song(3, 0, 1)], catalogueOf("en").library), {
    line: "Disc 3",
    spoken: "Disc 3",
    options: "Disc 3 options",
  });
});
