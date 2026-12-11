import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { readFavoritesFilter, storedFavoritesFilter, withFavorites } from "./index.ts";

const starred = (albumId: number, artistIds: readonly number[]) =>
  ({ source: "library", track: { albumId, artistIds } }) as const;

const album = (id: number, albumArtistIds: readonly number[]) => ({ id, albumArtistIds });

const sorted = (ids: ReadonlySet<number>): number[] => [...ids].sort((a, b) => a - b);

describe("withFavorites", () => {
  test("an album passes when one of its songs is a favorite; the others don't", () => {
    const passing = withFavorites([starred(1, [10])], [album(1, [10]), album(2, [10])]);
    assert.deepEqual(sorted(passing.albumIds), [1]);
  });

  test("every artist credited on a favorite passes, featured artists included", () => {
    const passing = withFavorites([starred(1, [10, 11, 12])], [album(1, [10])]);
    assert.deepEqual(sorted(passing.artistIds), [10, 11, 12]);
  });

  test("the album artist of a favorite's album passes, though not credited on it", () => {
    const passing = withFavorites([starred(1, [11])], [album(1, [20, 21]), album(2, [30])]);
    assert.deepEqual(sorted(passing.artistIds), [11, 20, 21]);
  });

  test("an artist with no favorite doesn't pass, even with an album in the Library", () => {
    const passing = withFavorites([starred(1, [10])], [album(1, [10]), album(2, [30])]);
    assert.equal(passing.artistIds.has(30), false);
  });

  test("a favorite without a file adds nothing", () => {
    const passing = withFavorites(
      [{ source: "stream" }, { source: "unsearched" }, { source: "unavailable" }],
      [album(1, [10])],
    );
    assert.deepEqual(sorted(passing.albumIds), []);
    assert.deepEqual(sorted(passing.artistIds), []);
  });

  test("no favorites: nothing passes", () => {
    const passing = withFavorites([], [album(1, [10])]);
    assert.equal(passing.albumIds.size + passing.artistIds.size, 0);
  });
});

describe("the Favorites filter, as stored", () => {
  test("is off when nothing is stored", () => {
    assert.equal(readFavoritesFilter(null), false);
  });

  test("is on only for what turning it on stores", () => {
    assert.equal(readFavoritesFilter(storedFavoritesFilter(true)), true);
    for (const stored of ["", "off", "true", "1", "ON"])
      assert.equal(readFavoritesFilter(stored), false, stored);
  });

  test("stores nothing when off", () => {
    assert.equal(storedFavoritesFilter(false), null);
  });
});
