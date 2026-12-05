import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  DEFAULT_DJ_SETTINGS,
  djMixSliders,
  rankRadioSongs,
  type DjSettings,
  type YtAlbumSong,
} from "./index.ts";

const song = (videoId: string): YtAlbumSong => ({
  videoId,
  title: `Song ${videoId}`,
  artists: ["Picked"],
  album: null,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

describe("ranking under Popularity", () => {
  /** A radio whose first song is in no other radio and whose second is in many. */
  const order = (settings: DjSettings): string[] =>
    rankRadioSongs(
      { artists: ["Picked"] },
      {
        pages: [{ id: "artist:picked", artists: ["Picked"], songs: [song("rare"), song("hit")] }],
        popularityOf: (videoId) => (videoId === "hit" ? 1 : 0),
      },
      djMixSliders(settings),
    ).map((ranked) => ranked.song!.videoId);

  test("at the middle step, the radio's order stands", () => {
    assert.deepEqual(order(DEFAULT_DJ_SETTINGS), ["rare", "hit"]);
  });

  test("Hits raises the songs many radios hold", () => {
    assert.deepEqual(order({ ...DEFAULT_DJ_SETTINGS, popularity: 1 }), ["hit", "rare"]);
  });

  test("Deep cuts lowers them", () => {
    const hitFirst = (settings: DjSettings): string[] =>
      rankRadioSongs(
        { artists: ["Picked"] },
        {
          pages: [{ id: "artist:picked", artists: ["Picked"], songs: [song("hit"), song("rare")] }],
          popularityOf: (videoId) => (videoId === "hit" ? 1 : 0),
        },
        djMixSliders(settings),
      ).map((ranked) => ranked.song!.videoId);
    assert.deepEqual(hitFirst(DEFAULT_DJ_SETTINGS), ["hit", "rare"]);
    assert.deepEqual(hitFirst({ ...DEFAULT_DJ_SETTINGS, popularity: 5 }), ["rare", "hit"]);
  });
});
