import assert from "node:assert/strict";
import { test } from "node:test";

import {
  listeningHistoryDays,
  findListeningHistory,
  listeningHistoryRowState,
  listeningHistorySongs,
} from "./index.ts";

const at = (year: number, month: number, day: number, hour = 12) =>
  new Date(year, month - 1, day, hour).getTime();

test("history groups local calendar days, newest first, with familiar day headers", () => {
  const plays = [
    { id: 1, startedAt: at(2025, 12, 31) },
    { id: 2, startedAt: at(2026, 10, 18) },
    { id: 3, startedAt: at(2026, 10, 19) },
    { id: 4, startedAt: at(2026, 10, 24) },
    { id: 5, startedAt: at(2026, 10, 25, 1) },
    { id: 6, startedAt: at(2026, 10, 25, 15) },
  ];
  const days = listeningHistoryDays(plays, at(2026, 10, 25, 16));
  assert.deepEqual(
    days.map(({ title, plays: entries }) => [title, entries.map(({ id }) => id)]),
    [
      ["Today", [6, 5]],
      ["Yesterday", [4]],
      ["Monday", [3]],
      ["October 18", [2]],
      ["December 31, 2025", [1]],
    ],
  );
});

test("midnight and the year boundary use local dates, and adjacent pages share a day key", () => {
  const now = new Date(2026, 0, 1, 0, 5).getTime();
  const late = { startedAt: new Date(2025, 11, 31, 23, 59).getTime() };
  const early = { startedAt: new Date(2025, 11, 31, 0, 1).getTime() };
  assert.equal(listeningHistoryDays([late], now)[0]?.title, "Yesterday");
  assert.equal(
    listeningHistoryDays([late], now)[0]?.key,
    listeningHistoryDays([early], now)[0]?.key,
  );
  assert.equal(listeningHistoryDays([{ startedAt: now }], now)[0]?.title, "Today");
  assert.deepEqual(listeningHistoryDays([], now), []);
});

test("a yesterday with 25 hours and a spring day with 23 hours keep their calendar headers", () => {
  // Run this suite in America/New_York as well: these days straddle both DST changes.
  assert.equal(
    listeningHistoryDays([{ startedAt: at(2026, 11, 1, 0) }], at(2026, 11, 2, 0))[0]?.title,
    "Yesterday",
  );
  assert.equal(
    listeningHistoryDays([{ startedAt: at(2026, 3, 7, 23) }], at(2026, 3, 9, 0))[0]?.title,
    "Saturday",
  );
});

test("Portuguese history heads today and yesterday from the catalogue", () => {
  assert.deepEqual(
    listeningHistoryDays(
      [{ startedAt: at(2026, 10, 25, 9) }, { startedAt: at(2026, 10, 24, 22) }],
      at(2026, 10, 25, 12),
      "pt-BR",
    ).map((day) => day.title),
    ["Hoje", "Ontem"],
  );
});

test("Portuguese history formats calendar headings without changing grouping", () => {
  const days = listeningHistoryDays(
    [
      { startedAt: at(2026, 10, 19) },
      { startedAt: at(2026, 10, 18) },
      { startedAt: at(2025, 12, 31) },
    ],
    at(2026, 10, 25),
    "pt-BR",
  );
  assert.deepEqual(
    days.map((day) => day.title),
    ["Segunda-feira", "18 de outubro", "31 de dezembro de 2025"],
  );
});

test("history finds snapshot words across fields with Search folding and keeps each play in order", () => {
  const snapshot = (title: string, artist: string, album: string | null) => ({
    title,
    artist,
    album,
    artworkPath: null,
    thumbPath: null,
  });
  const plays = [
    { id: 3, snapshot: snapshot("Déjà Vu", "Beyoncé", "Live") },
    { id: 2, snapshot: snapshot("Other", "Beyoncé", "Déjà Vu") },
    { id: 1, snapshot: snapshot("Déjà Vu", "Beyoncé", "Live") },
  ];
  assert.deepEqual(
    findListeningHistory(plays, "BEYO deja").map((p) => p.id),
    [3, 2, 1],
  );
  assert.deepEqual(
    findListeningHistory(plays, "vu live").map((p) => p.id),
    [3, 1],
  );
  assert.deepEqual(findListeningHistory(plays, "eja"), []);
  assert.deepEqual(findListeningHistory(plays, "missing"), []);
  assert.deepEqual(findListeningHistory(plays, " -- "), plays);
});

test("a play replays its Library song, else its stream while YT Music can play it", () => {
  const stream = { videoId: "abc" };
  const none = new Set<string>();
  const state = listeningHistoryRowState;
  assert.deepEqual(state({ song: { path: "/a.flac" }, streamedSong: stream }, false, none), {
    replays: "library",
    missing: false,
    unavailable: false,
    disabled: false,
  });
  assert.deepEqual(state({ song: { path: null }, streamedSong: null }, true, none), {
    replays: "library",
    missing: true,
    unavailable: false,
    disabled: false,
  });
  assert.deepEqual(state({ song: null, streamedSong: stream }, true, none), {
    replays: "stream",
    missing: false,
    unavailable: false,
    disabled: false,
  });
  // YT Music off, or a video YouTube refused this session: dimmed, and it doesn't play.
  for (const [ytMusic, refused] of [
    [false, none],
    [true, new Set(["abc"])],
  ] as const)
    assert.deepEqual(state({ song: null, streamedSong: stream }, ytMusic, refused), {
      replays: null,
      missing: false,
      unavailable: true,
      disabled: false,
    });
  // A song removed from the Library with no stream to fall back on.
  assert.deepEqual(state({ song: null, streamedSong: null }, true, none), {
    replays: null,
    missing: false,
    unavailable: true,
    disabled: true,
  });
});

test("a removed song with no video searches YouTube Music on a phone while YT Music is on", () => {
  const none = new Set<string>();
  const state = listeningHistoryRowState;
  const gone = { song: null, streamedSong: null, songId: 4 };
  assert.deepEqual(state(gone, true, none, true), {
    replays: "search",
    missing: false,
    unavailable: false,
    disabled: false,
  });
  // YT Music off, a play with no song, or a list that doesn't search (desktop): nothing plays.
  for (const [play, ytMusic, searches] of [
    [gone, false, true],
    [{ ...gone, songId: null }, true, true],
    [gone, true, false],
  ] as const)
    assert.deepEqual(state(play, ytMusic, none, searches), {
      replays: null,
      missing: false,
      unavailable: true,
      disabled: true,
    });
});

test("checked plays act on each song once, in the order checked, without songs that are gone", () => {
  const library = (id: number) => ({ id, path: `/${id}.mp3` });
  const stream = (videoId: string) => ({ videoId });
  const plays = [
    { id: 1, song: library(7), streamedSong: null },
    { id: 2, song: null, streamedSong: stream("a") },
    { id: 3, song: library(7), streamedSong: stream("b") },
    { id: 4, song: null, streamedSong: null },
    { id: 5, song: library(8), streamedSong: null },
    { id: 6, song: null, streamedSong: stream("a") },
  ];
  assert.deepEqual(
    listeningHistorySongs(plays).map(({ id }) => id),
    [1, 2, 5],
  );
});

test("history day titles omit the repeated month when a visible month selector names it", () => {
  const days = listeningHistoryDays(
    [{ startedAt: at(2026, 10, 12, 16) }, { startedAt: at(2026, 10, 11, 16) }],
    at(2026, 10, 25, 16),
    "en",
    false,
  );
  assert.deepEqual(
    days.map(({ title }) => title),
    ["12", "11"],
  );
});

test("compact History headings name each older month once even for identical day numbers", () => {
  const plays = [at(2026, 11, 15), at(2026, 10, 15), at(2026, 10, 14)].map((startedAt) => ({
    startedAt,
  }));
  const now = at(2026, 12, 5);
  assert.deepEqual(
    listeningHistoryDays(plays, now, "pt-BR", false).map((day) => day.title),
    ["15", "15 de outubro", "14"],
  );
  assert.deepEqual(
    listeningHistoryDays(plays, now, "en", false).map((day) => day.title),
    ["15", "October 15", "14"],
  );
  assert.deepEqual(
    listeningHistoryDays(plays, now, "en").map((day) => day.title),
    ["November 15", "October 15", "October 14"],
  );
});

test("compact History identifies the previous year even when the boundary is yesterday", () => {
  const now = at(2027, 1, 1);
  const plays = [now, at(2026, 12, 31), at(2026, 12, 30)].map((startedAt) => ({ startedAt }));
  assert.deepEqual(
    listeningHistoryDays(plays, now, "en", false).map((day) => day.title),
    ["Today", "December 31, 2026", "Wednesday"],
  );
  assert.deepEqual(
    listeningHistoryDays(plays, now, "pt-BR", false).map((day) => day.title),
    ["Hoje", "31 de dezembro de 2026", "Quarta-feira"],
  );
  assert.deepEqual(
    listeningHistoryDays(plays, now, "en").map((day) => day.title),
    ["Today", "Yesterday", "Wednesday"],
  );
});
