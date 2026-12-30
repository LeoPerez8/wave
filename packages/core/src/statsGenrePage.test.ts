import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";

import {
  genreFamilyName,
  genrePlayShares,
  statsGenre,
  statsGenreRoute,
  type RecapSongGenre,
  type SongPlayTotals,
  type TrackRef,
} from "./index.ts";

const library = (id: number): TrackRef => ({ kind: "library", id });
const streamed = (videoId: string): TrackRef => ({ kind: "yt", videoId });
const played = (song: TrackRef, countedPlays: number, latestPlayAt = 0): SongPlayTotals => ({
  song,
  countedPlays,
  latestPlayAt,
  listenedMs: 0,
  sortKey: "",
});

const totals = [
  played(library(1), 2),
  played(streamed("rock-stream"), 6),
  played(library(2), 4),
  played(library(3), 8),
  played(streamed("unknown"), 50),
];
const tags: RecapSongGenre[] = [
  { id: 1, genre: "Rock" },
  { id: "rock-stream", genre: "Rock" },
  { id: 2, genre: "Rock", genres: ["Rock", "Jazz"] },
  { id: 3, genre: "Pop" },
  { id: "unknown", genre: null },
];

describe("statsGenre", () => {
  test("Alternative has its own share and page, while Alternative Rock stays in Rock", () => {
    const songs = [played(library(1), 4), played(streamed("alt"), 2), played(library(2), 2)];
    const genres = [
      { id: 1, genre: "Alternativo", genres: ["Alternativo", "Alternative"] },
      { id: "alt", genre: "Alternative" },
      { id: 2, genre: "Alternative Rock" },
    ];
    const alternative = statsGenre(songs, genres, "alternative");
    assert.equal(alternative?.share, 0.75);
    assert.deepEqual(alternative.songs, songs.slice(0, 2));
    assert.deepEqual(statsGenre(songs, genres, "rock")?.songs, songs.slice(2));
    assert.equal(genreFamilyName(alternative.family.name, en), "Alternative");
    assert.equal(genreFamilyName(alternative.family.name, ptBR), "Alternativo");
  });

  test("a family's songs, streamed ones included, most played first with their whole counts", () => {
    assert.deepEqual(
      statsGenre(totals, tags, "rock")?.songs.map(({ song, countedPlays }) => [song, countedPlays]),
      [
        [streamed("rock-stream"), 6],
        [library(2), 4],
        [library(1), 2],
      ],
    );
  });

  test("its share is its bar's: a song in two families weighs half in each, unknown genres none", () => {
    const bars = genrePlayShares(
      totals.map(({ song, ...plays }) => ({
        ...plays,
        id: song.kind === "library" ? song.id : song.videoId,
      })),
      tags,
    );
    assert.equal(bars.length, 3);
    for (const bar of bars) {
      const genre = statsGenre(totals, tags, bar.family.key);
      assert.equal(genre?.share, bar.share);
      assert.deepEqual(genre?.family, bar.family);
    }
    assert.equal(statsGenre(totals, tags, "rock")?.share, 0.5);
  });

  test("a family below the podium's five still has its page", () => {
    const names = ["Rock", "Pop", "Jazz", "Metal", "Classical", "Reggae"];
    const genre = statsGenre(
      names.map((_, index) => played(library(index), 10 - index)),
      names.map((name, id) => ({ id, genre: name })),
      "reggae",
    );
    assert.equal(genre?.family.name, "Reggae");
    assert.equal(genre?.share, 5 / 45);
  });

  test("null for a family with no counted play", () => {
    assert.equal(statsGenre(totals, tags, "metal"), null);
    assert.equal(statsGenre([played(library(1), 0)], tags, "rock"), null);
    assert.equal(statsGenre([], [], "rock"), null);
  });
});

describe("statsGenreRoute", () => {
  test("reads a genre page's route, the first value of a repeated param", () => {
    assert.deepEqual(statsGenreRoute("rock", "week"), { family: "rock", period: "week" });
    assert.deepEqual(statsGenreRoute(["rock", "pop"], ["all", "week"]), {
      family: "rock",
      period: "all",
    });
  });

  test("rejects a missing family and an unknown period", () => {
    assert.equal(statsGenreRoute(undefined, "week"), undefined);
    assert.equal(statsGenreRoute("", "week"), undefined);
    assert.equal(statsGenreRoute("rock", "decade"), undefined);
    assert.equal(statsGenreRoute("rock", undefined), undefined);
  });
});

test("the page says its share and period in both languages", () => {
  const share = 0.569;
  assert.equal(
    ptBR.stats.genre.shareOf.month(ptBR.stats.genrePercent(share)),
    "56,9% das reproduções dos últimos 30 dias",
  );
  assert.equal(
    en.stats.genre.shareOf.month(en.stats.genrePercent(share)),
    "56.9% of plays in the last 30 days",
  );
  assert.equal(ptBR.stats.genre.shareOf.all("10%"), "10% de todas as reproduções");
  assert.equal(en.stats.genre.shareOf.all("10%"), "10% of all plays");
});
