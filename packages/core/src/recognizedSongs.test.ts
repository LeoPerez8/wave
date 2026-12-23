import assert from "node:assert/strict";
import { test } from "node:test";

import {
  RECOGNIZED_SONGS_KEPT,
  recognizedSongArtwork,
  recognizedSongDays,
  recognizedSongsActedOn,
  recognizedSongsDropped,
  type RecognizeMatch,
  type RecognizedSong,
  type RecognizeTrack,
  type UnsearchedSong,
} from "./index.ts";

const at = (year: number, month: number, day: number, hour = 12) =>
  new Date(year, month - 1, day, hour).getTime();

const SONG: RecognizedSong = {
  title: "Song",
  artist: "Artist",
  album: null,
  coverUrl: null,
  isrc: null,
  releaseYear: null,
};

const UNSEARCHED = {
  title: "Song",
  artists: ["Artist"],
  album: null,
  durationMs: null,
  artworkUrl: null,
};

test("recognized songs group by local day, newest first, under Today, Yesterday and the date", () => {
  const rows = [
    { id: 1, at: at(2025, 12, 31) },
    { id: 2, at: at(2026, 10, 18) },
    { id: 3, at: at(2026, 10, 23) },
    { id: 4, at: at(2026, 10, 24) },
    { id: 5, at: at(2026, 10, 25, 1) },
    { id: 6, at: at(2026, 10, 25, 15) },
  ];
  const days = recognizedSongDays(rows, at(2026, 10, 25, 16));
  assert.deepEqual(
    days.map(({ title, songs }) => [title, songs.map(({ id }) => id)]),
    [
      ["Today", [6, 5]],
      ["Yesterday", [4]],
      ["October 23", [3]],
      ["October 18", [2]],
      ["December 31, 2025", [1]],
    ],
  );
});

test("a day's headers follow the app's language", () => {
  const rows = [
    { id: 1, at: at(2026, 10, 25, 9) },
    { id: 2, at: at(2026, 10, 24, 9) },
    { id: 3, at: at(2026, 10, 20, 9) },
  ];
  assert.deepEqual(
    recognizedSongDays(rows, at(2026, 10, 25, 16), "pt-BR").map(({ title }) => title),
    ["Hoje", "Ontem", "20 de outubro"],
  );
});

test("two matches in the same second keep the newer row first", () => {
  const rows = [
    { id: 7, at: at(2026, 10, 25, 9) },
    { id: 8, at: at(2026, 10, 25, 9) },
  ];
  assert.deepEqual(
    recognizedSongDays(rows, at(2026, 10, 25, 16))[0]?.songs.map(({ id }) => id),
    [8, 7],
  );
});

test("only the newest 500 are kept: the rest are dropped, oldest first", () => {
  assert.equal(RECOGNIZED_SONGS_KEPT, 500);
  const rows = Array.from({ length: 503 }, (_, i) => ({ id: i + 1, at: 1000 + i }));
  // Shuffled input: what is dropped depends on when, not on the order rows came in.
  const shuffled = [...rows.slice(250), ...rows.slice(0, 250)];
  assert.deepEqual(recognizedSongsDropped(shuffled), [1, 2, 3]);
  assert.deepEqual(recognizedSongsDropped(rows.slice(0, 500)), []);
  assert.deepEqual(
    recognizedSongsDropped(rows, 2),
    rows.slice(0, 501).map(({ id }) => id),
  );
});

test("a row's cover is Shazam's, then the Library's, then the result's", () => {
  const files = { thumbPath: "/thumb.jpg" };
  const withCover = { ...SONG, coverUrl: "https://shazam/cover.jpg" };
  const library: RecognizeMatch = {
    song: SONG,
    result: {
      kind: "library",
      trackId: 4,
      song: { ...UNSEARCHED, artworkUrl: "https://yt/cover.jpg" },
    },
  };
  const stream: RecognizeMatch = {
    song: SONG,
    result: {
      kind: "unsearched",
      song: { ...UNSEARCHED, artworkUrl: "https://yt/cover.jpg" },
    },
  };
  assert.deepEqual(recognizedSongArtwork({ ...library, song: withCover }, files), {
    kind: "remote",
    url: "https://shazam/cover.jpg",
    size: "thumbnail",
  });
  assert.deepEqual(recognizedSongArtwork(library, files), { kind: "file", files });
  assert.deepEqual(recognizedSongArtwork(library, null), {
    kind: "remote",
    url: "https://yt/cover.jpg",
    size: "thumbnail",
  });
  assert.deepEqual(recognizedSongArtwork(stream, null), {
    kind: "remote",
    url: "https://yt/cover.jpg",
    size: "thumbnail",
  });
  assert.deepEqual(recognizedSongArtwork({ song: SONG, result: null }, null), {
    kind: "placeholder",
  });
});

const track = (id: number, title = "Song"): RecognizeTrack => ({
  id,
  title,
  artist: "Artist",
  album: "Album",
  durationMs: 200_000,
});
const libraryMatch = (trackId: number): RecognizeMatch => ({
  song: SONG,
  result: {
    kind: "library",
    trackId,
    song: { ...UNSEARCHED, title: "Song (as listed)", durationMs: 200_000 },
  },
});
const videoMatch = (videoId: string): RecognizeMatch => ({
  song: SONG,
  result: { kind: "stream", song: { ...UNSEARCHED, videoId, explicit: false } },
});
const library = (...tracks: readonly RecognizeTrack[]) => ({
  tracks,
  find: (song: UnsearchedSong) => tracks.find(({ title }) => title === song.title) ?? null,
});

test("a match acts as the Library song or the YT Music song it resolved to", () => {
  assert.deepEqual(
    recognizedSongsActedOn([libraryMatch(4), videoMatch("abc")], library(track(3), track(4))),
    [
      { source: "library", track: track(4) },
      { source: "stream", song: { ...UNSEARCHED, videoId: "abc", explicit: false } },
    ],
  );
});

test("a match never found acts as an unsearched song, without why it wasn't found", () => {
  const notFound: RecognizeMatch = {
    song: SONG,
    result: { kind: "unavailable", song: { ...UNSEARCHED, reason: "notFound" } },
  };
  const unsearched: RecognizeMatch = {
    song: SONG,
    result: { kind: "unsearched", song: { ...UNSEARCHED, title: "Other" } },
  };
  assert.deepEqual(recognizedSongsActedOn([notFound, unsearched], library()), [
    { source: "unsearched", song: UNSEARCHED },
    { source: "unsearched", song: { ...UNSEARCHED, title: "Other" } },
  ]);
});

test("a match whose lookup was cancelled acts as the Library's song when it has it, else unsearched", () => {
  const cancelled: RecognizeMatch = {
    song: { ...SONG, artist: "Artist & Guest", album: "Album", coverUrl: "https://shazam/c.jpg" },
    result: null,
  };
  assert.deepEqual(recognizedSongsActedOn([cancelled], library(track(4))), [
    { source: "library", track: track(4) },
  ]);
  assert.deepEqual(recognizedSongsActedOn([cancelled], library()), [
    {
      source: "unsearched",
      song: {
        title: "Song",
        artists: ["Artist", "Guest"],
        album: "Album",
        durationMs: null,
        artworkUrl: "https://shazam/c.jpg",
      },
    },
  ]);
});

test("a match whose Library song is gone acts as another copy of it, else as the song it was", () => {
  assert.deepEqual(recognizedSongsActedOn([libraryMatch(4)], library(track(9))), [
    { source: "library", track: track(9) },
  ]);
  assert.deepEqual(recognizedSongsActedOn([libraryMatch(4)], library()), [
    {
      source: "unsearched",
      song: { ...UNSEARCHED, title: "Song (as listed)", durationMs: 200_000 },
    },
  ]);
});

test("a song recognized twice is acted on once, where it comes first", () => {
  assert.deepEqual(
    recognizedSongsActedOn(
      [videoMatch("abc"), libraryMatch(4), videoMatch("abc"), libraryMatch(4)],
      library(track(4)),
    ).map(({ source }) => source),
    ["stream", "library"],
  );
});
