import assert from "node:assert/strict";
import { test } from "node:test";
import { genrePlayShares } from "./index.ts";

const totals = (id: number | string, countedPlays: number) => ({
  id,
  countedPlays,
  listenedMs: 0,
  latestPlayAt: 0,
  sortKey: String(id),
});

test("up to five families are listed unless asked for more", () => {
  const genres = ["Rock", "Pop", "Jazz", "Metal", "Hip-Hop", "Classical"];
  const songs = genres.map((_, id) => totals(id, 10 - id));
  const tagged = genres.map((genre, id) => ({ id, genre }));
  assert.equal(genrePlayShares(songs, tagged).length, 5);
  const all = genrePlayShares(songs, tagged, Infinity);
  assert.equal(all.length, 6);
  assert.deepEqual(all.slice(0, 5), genrePlayShares(songs, tagged));
});

test("period genres include known streamed songs and exclude unknown genres from shares", () => {
  assert.deepEqual(
    genrePlayShares(
      [totals(1, 2), totals("video", 6), totals("miss", 20), totals("pending", 10)],
      [
        { id: 1, genre: "Rock" },
        { id: "video", genre: "Pop" },
        { id: "miss", genre: null },
      ],
    ).map(({ family, share }) => [family.name, share]),
    [
      ["Pop", 0.75],
      ["Rock", 0.25],
    ],
  );
});
