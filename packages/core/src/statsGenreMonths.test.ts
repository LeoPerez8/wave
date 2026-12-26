import assert from "node:assert/strict";
import { test } from "node:test";

import {
  genrePlayShares,
  listeningSpans,
  statsGenreMonths,
  type GenreMonthPlays,
  type RecapSongGenre,
} from "./index.ts";

const NOW = new Date(2026, 11, 25, 18).getTime();
const SPANS = listeningSpans("year", NOW, null);
const JANUARY = 0;
const DECEMBER = 11;

const GENRES: readonly RecapSongGenre[] = [
  { id: 1, genre: "Rock" },
  { id: 2, genre: "Pop" },
  { id: "stream", genre: "Hip-Hop" },
  { id: 4, genre: "Jazz" },
  { id: 5, genre: "Metal" },
  { id: 6, genre: "Rock", genres: ["Rock", "Pop"] },
  { id: 7, genre: null },
];
const plays = (
  month: number,
  counts: Readonly<Record<number | string, number>>,
): GenreMonthPlays[] =>
  Object.entries(counts).map(([id, countedPlays]) => ({
    month,
    id: id === "stream" ? id : Number(id),
    countedPlays,
  }));
const shown = (played: readonly GenreMonthPlays[], language: "en" | "pt-BR" = "en") =>
  statsGenreMonths(played, GENRES, SPANS, language);

test("the three largest families and the others, in every month", () => {
  const months = shown([
    ...plays(JANUARY, { 1: 6, 2: 2, stream: 1, 4: 1 }),
    ...plays(DECEMBER, { 1: 4, 2: 3, stream: 2, 4: 0, 5: 1 }),
  ])!;
  assert.deepEqual(
    months.families.map(({ family, share }) => [family.name, share]),
    [
      ["Rock", 0.5],
      ["Pop", 0.25],
      ["Hip-Hop", 0.15],
    ],
  );
  assert.ok(Math.abs(months.other - 0.1) < 1e-9);
  assert.equal(months.months.length, 12);
  assert.deepEqual(
    months.months[JANUARY]!.map((share) => Math.round(share * 100)),
    [60, 20, 10, 10],
  );
  assert.deepEqual(
    months.months[DECEMBER]!.map((share) => Math.round(share * 100)),
    [40, 30, 20, 10],
  );
  // Nothing was heard between them.
  assert.ok(months.months.slice(1, 11).every((month) => month === null));
});

test("shares are the podium's: a song in two families counts half for each", () => {
  const played = [...plays(JANUARY, { 6: 10 }), ...plays(DECEMBER, { 1: 5, 2: 1, 7: 40 })];
  const months = shown(played)!;
  const podium = genrePlayShares(
    played.map((song) => ({ ...song, sortKey: "", listenedMs: 0, latestPlayAt: 0 })),
    GENRES,
  );
  assert.deepEqual(months.families, podium);
  assert.equal(months.other, 0);
});

test("the months are named in the listener's language", () => {
  const played = [...plays(JANUARY, { 1: 10 }), ...plays(DECEMBER, { 1: 10 })];
  assert.equal(shown(played)?.axis.join(""), "JFMAMJJASOND");
  assert.deepEqual([shown(played)?.from, shown(played)?.to], ["January 2026", "December 2026"]);
  assert.equal(shown(played, "pt-BR")?.from, "janeiro de 2026");
});

test("left out with one month alone, few plays or no known genre", () => {
  assert.equal(shown(plays(DECEMBER, { 1: 60 })), null);
  assert.equal(shown([...plays(JANUARY, { 1: 4 }), ...plays(DECEMBER, { 1: 5 })]), null);
  assert.equal(shown([...plays(JANUARY, { 7: 40 }), ...plays(DECEMBER, { 7: 40 })]), null);
  assert.equal(shown([]), null);
});
