/// <reference types="node" />
/** Library Health's genres: what it offers for a song's tag, and what Fix Songs may write. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { healthGenreUpdates } from "./genreClassifier.ts";

const song = { album: "", durationMs: 0, year: 2015, genre: "Rock", path: "1.mp3" };
const lushLife = { ...song, title: "Lush Life", artist: "Zara Larsson" };
const numb = { ...song, title: "Numb", artist: "Linkin Park" };

const offered = async (
  files: Parameters<typeof healthGenreUpdates>[0],
  selected?: ReadonlySet<string>,
) => (await healthGenreUpdates(files, selected)).map((file) => file.genreReplacement ?? null);

test("a Last.fm label is offered through 2020, and never one the artist doesn't support", async () => {
  // The only song by its artist in the index.
  const alone = { ...song, title: "Voices Carry", artist: "'Til Tuesday" };
  assert.deepEqual(await offered([lushLife, numb, alone]), [null, "Nu Metal", null]);
  assert.deepEqual(
    await offered([
      { ...numb, year: 2021 },
      { ...numb, year: null },
    ]),
    [null, null],
  );
  assert.deepEqual(
    await offered([
      { ...numb, genre: null },
      { ...numb, genre: "nu metal" },
    ]),
    [null, null],
  );
});

test("a broad label is offered over a broad tag, never over a precise one", async () => {
  const pop = { ...song, title: "Uncover", artist: "Zara Larsson" };
  assert.deepEqual(await offered([pop, { ...pop, genre: "Metalcore" }]), ["Pop", null]);
});

test("the confirmed genre of a wrongly tagged song is offered as it is, once selected", async () => {
  const wrong = { ...lushLife, genre: "Melodic Death Metal", genreReplacement: "Pop" };
  assert.deepEqual(await offered([wrong, numb], new Set(["other.mp3"])), [null, null]);
  assert.deepEqual(await offered([wrong]), ["Pop"]);
});
