import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { nothingToShow, type ListenerHoldings } from "./index.ts";

const nothing: ListenerHoldings = {
  songs: 0,
  playlists: 0,
  favorites: 0,
  followedArtists: 0,
  played: false,
  ytMusic: false,
};

describe("nothingToShow", () => {
  test("holds with no song, playlist, play, favourite, followed artist and YT Music off", () => {
    assert.equal(nothingToShow(nothing), true);
  });

  test("anything held, or YT Music on, is something to show", () => {
    for (const held of [
      { songs: 1 },
      { playlists: 1 },
      { favorites: 1 },
      { followedArtists: 1 },
      { played: true },
      { ytMusic: true },
    ])
      assert.equal(nothingToShow({ ...nothing, ...held }), false, JSON.stringify(held));
  });

  test("an unanswered read is never taken for nothing", () => {
    for (const key of ["songs", "playlists", "favorites", "followedArtists", "played"] as const)
      assert.equal(nothingToShow({ ...nothing, [key]: undefined }), false, key);
  });
});
