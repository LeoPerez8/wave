import assert from "node:assert/strict";
import { test } from "node:test";
import {
  finishSteps,
  formatLogEntry,
  magicGenreCoverageLine,
  magicGenreCoverageRates,
  magicGenreCoverageSteps,
  parseMagicGenreCoverageLine,
  rankRadioSongs,
  type MagicRanking,
  type StreamGenres,
  type YtAlbumSong,
} from "./index.ts";

const stream = (videoId: string, artist: string): YtAlbumSong => ({
  videoId,
  title: `Invented ${videoId}`,
  artists: [artist],
  album: null,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

const KNOWN: Readonly<Record<string, StreamGenres>> = {
  tagged: { genres: ["Rock"] },
  hinted: { genreHints: ["Rock"] },
  // Deezer's name for two genres says neither.
  odd: { genres: ["Rap/Funk Brasileiro"] },
};
const genresOf = (videoId: string) => KNOWN[videoId];

/** The ranking of [songs] the Magic Queue makes, "Profiled" being the one artist it knows. */
const ranking = (songs: readonly YtAlbumSong[], files: readonly string[] = []): MagicRanking => ({
  songs: rankRadioSongs(
    { artists: [], profile: new Map([["rock", 1]]) },
    {
      pages: [{ id: "radio", artists: [], songs }],
      profileOf: (artist) => (artist === "Profiled" ? new Map([["rock", 1]]) : null),
      streamGenresOf: genresOf,
      inLibrary: ({ videoId }) =>
        files.includes(videoId) ? { trackId: "7", artists: [], genre: null, style: null } : null,
    },
  ),
  genresOf,
});

const coverage = (rankings: readonly MagicRanking[], taken: readonly string[]) =>
  finishSteps(
    magicGenreCoverageSteps(rankings, new Set(taken), ({ videoId }) => videoId === "labelled"),
  );

const SONGS = [
  stream("tagged", "Profiled"),
  stream("hinted", "Nobody"),
  stream("plain", "Profiled"),
  stream("labelled", "Nobody"),
  stream("odd", "Nobody"),
  stream("file", "Nobody"),
];

test("counts where each streamed candidate's genre comes from, and the same for those taken", () => {
  assert.deepEqual(coverage([ranking(SONGS, ["file"])], ["yt:tagged", "yt:labelled", "7"]), {
    ranked: { own: 2, artist: 1, none: 2, lastFm: 1 },
    taken: { own: 1, artist: 0, none: 1, lastFm: 1 },
  });
});

test("a song in several of the batch's rankings counts once", () => {
  assert.deepEqual(coverage([ranking(SONGS.slice(2, 5)), ranking(SONGS.slice(2, 4))], []), {
    ranked: { own: 0, artist: 1, none: 2, lastFm: 1 },
    taken: { own: 0, artist: 0, none: 0, lastFm: 0 },
  });
});

test("counting stops after each song, for a background slice", () => {
  const steps = magicGenreCoverageSteps([ranking(SONGS)], new Set(), () => false);
  let count = 0;
  while (steps.next().done !== true) count += 1;
  assert.equal(count, SONGS.length);
});

const COUNTED = {
  ranked: { own: 61, artist: 50, none: 32, lastFm: 12 },
  taken: { own: 3, artist: 2, none: 1, lastFm: 0 },
};

test("the line holds counts only, and reads back", () => {
  const line = magicGenreCoverageLine(COUNTED);
  assert.equal(
    line,
    "Magic Queue batch genres: ranked=143 own=61 artist=50 none=32 lastfm=12 taken=6 own=3 artist=2 none=1 lastfm=0",
  );
  const entry = formatLogEntry({
    at: Date.UTC(2026, 0, 2),
    level: "info",
    tag: "MagicQueue",
    message: line,
  });
  assert.deepEqual(parseMagicGenreCoverageLine(entry.trimEnd()), COUNTED);
  for (const other of ["", "Magic Queue play: start=home", line.replace("own=3", "own=x")])
    assert.equal(parseMagicGenreCoverageLine(other), null);
});

test("the rates are of every batch's songs together, and none without a song", () => {
  const second = {
    ranked: { own: 0, artist: 0, none: 57, lastFm: 0 },
    taken: { own: 0, artist: 2, none: 0, lastFm: 0 },
  };
  assert.deepEqual(magicGenreCoverageRates([COUNTED, second]), {
    batches: 2,
    ranked: { songs: 200, none: 89 / 200, lastFm: 12 / 89 },
    taken: { songs: 8, none: 1 / 8, lastFm: 0 },
  });
  const nothing = { songs: 0, none: null, lastFm: null };
  assert.deepEqual(magicGenreCoverageRates([]), { batches: 0, ranked: nothing, taken: nothing });
});
