import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { nothingToShow, shownLibrarySections, type ListenerHoldings } from "./index.ts";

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

describe("shownLibrarySections", () => {
  const counts = { playlists: 0, artists: 3, albums: 0, songs: 5, genres: 0, favorites: 2 };

  test("hides the entries counting 0, in the Library's order, but always lists Playlists", () => {
    assert.deepEqual(shownLibrarySections(counts), ["playlists", "artists", "songs", "favorites"]);
  });

  test("an entry comes back once it counts something", () => {
    assert.deepEqual(shownLibrarySections({ ...counts, genres: 1 }), [
      "playlists",
      "artists",
      "songs",
      "genres",
      "favorites",
    ]);
  });

  test("lists every entry until the counts answer", () => {
    assert.deepEqual(shownLibrarySections(undefined), [
      "playlists",
      "artists",
      "albums",
      "songs",
      "genres",
      "favorites",
    ]);
  });
});
