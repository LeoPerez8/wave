import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { dislikedSongRows, type DislikedSong, type ListedDislike } from "./index.ts";

interface Track {
  readonly id: number;
  readonly artworkPath: string | null;
  readonly thumbPath: string | null;
}

const dislike = (
  key: string,
  title: string,
  artists: readonly string[],
  dislikedAt: number,
  read: Partial<Pick<ListedDislike<Track>, "track" | "artworkUrl">> = {},
): ListedDislike<Track> => ({
  key,
  title,
  artists,
  durationMs: 180_000,
  dislikedAt,
  track: null,
  artworkUrl: null,
  ...read,
});

const PINK_MOON = dislike("12", "Pink Moon", ["Nick Drake"], 1_000);
const ROAD = dislike("yt:abcdefghijk", "Road", ["Nick Drake", "John Cale"], 3_000);
const NORTHERN_SKY = dislike("40", "Northern Sky", [], 2_000);

const keys = (...songs: readonly DislikedSong[]): ReadonlySet<string> =>
  new Set(songs.map((song) => song.key));

describe("Settings › Disliked songs", () => {
  test("lists the Library's and YT Music's disliked songs alike, the newest first", () => {
    assert.deepEqual(
      dislikedSongRows([PINK_MOON, ROAD, NORTHERN_SKY], keys(PINK_MOON, ROAD, NORTHERN_SKY)).map(
        ({ key, title, artist }) => ({ key, title, artist }),
      ),
      [
        { key: "yt:abcdefghijk", title: "Road", artist: "Nick Drake & John Cale" },
        { key: "40", title: "Northern Sky", artist: "" },
        { key: "12", title: "Pink Moon", artist: "Nick Drake" },
      ],
    );
  });

  test("a song whose dislike was removed leaves the list at once", () => {
    assert.deepEqual(
      dislikedSongRows([ROAD, NORTHERN_SKY, PINK_MOON], keys(ROAD, PINK_MOON)).map(
        (row) => row.title,
      ),
      ["Road", "Pink Moon"],
    );
  });

  test("songs disliked at the same moment keep the order they were read in", () => {
    const first = dislike("1", "First", [], 5_000);
    const second = dislike("2", "Second", [], 5_000);
    assert.deepEqual(
      dislikedSongRows([first, second], keys(first, second)).map((row) => row.title),
      ["First", "Second"],
    );
  });

  test("a tap plays the Library's song, the YT Music song or one it searches for", () => {
    const track = { id: 7, artworkPath: "/art/7.jpg", thumbPath: "/art/7_thumb.jpg" };
    const cover = "https://img.example/road";
    const songs = [
      dislike("yt:downloaded", "Downloaded", ["Nick Drake"], 3, { track, artworkUrl: cover }),
      dislike("yt:streamed", "Streamed", ["Nick Drake"], 2, { artworkUrl: cover }),
      dislike("12", "Deleted", ["Nick Drake"], 1),
    ];
    const listed = { artists: ["Nick Drake"], album: null, durationMs: 180_000 };
    assert.deepEqual(
      dislikedSongRows(songs, keys(...songs)).map((row) => row.song),
      [
        { source: "library", track },
        {
          source: "stream",
          song: {
            ...listed,
            videoId: "streamed",
            title: "Streamed",
            artworkUrl: cover,
            explicit: false,
            albumId: null,
          },
        },
        { source: "unsearched", song: { ...listed, title: "Deleted", artworkUrl: null } },
      ],
    );
  });

  test("a Library song with no artwork shows its saved online cover, one with artwork keeps its own", () => {
    const cover = "https://img.example/road";
    const bare = { id: 7, artworkPath: null, thumbPath: null };
    const own = { id: 8, artworkPath: null, thumbPath: "/art/8_thumb.jpg" };
    const songs = [
      dislike("7", "Bare", [], 3, { track: bare, artworkUrl: cover }),
      dislike("8", "Own", [], 2, { track: own, artworkUrl: cover }),
      dislike("9", "Unknown", [], 1, { track: bare }),
    ];
    assert.deepEqual(
      dislikedSongRows(songs, keys(...songs)).map((row) => row.song),
      [
        { source: "library", track: { ...bare, artworkPath: cover } },
        { source: "library", track: own },
        { source: "library", track: bare },
      ],
    );
  });

  test("with no dislikes the list is empty", () => {
    assert.deepEqual(dislikedSongRows([], new Set()), []);
    assert.deepEqual(dislikedSongRows([PINK_MOON], new Set()), []);
  });
});
