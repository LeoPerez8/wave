import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  favoriteOwners,
  narrowToFavorites,
  readFavoritesFilter,
  storedFavoritesFilter,
} from "./index.ts";

const starred = (albumId: number, artistIds: readonly number[]) =>
  ({ source: "library", track: { albumId, artistIds } }) as const;

const album = (id: number, albumArtistIds: readonly number[]) => ({ id, albumArtistIds });

const sorted = (ids: ReadonlySet<number>): number[] => [...ids].sort((a, b) => a - b);

describe("favoriteOwners", () => {
  test("an album passes when one of its songs is a favorite; the others don't", () => {
    const owners = favoriteOwners([starred(1, [10])], [album(1, [10]), album(2, [10])]);
    assert.deepEqual(sorted(owners.albumIds), [1]);
  });

  test("every artist credited on a favorite passes, featured artists included", () => {
    const owners = favoriteOwners([starred(1, [10, 11, 12])], [album(1, [10])]);
    assert.deepEqual(sorted(owners.artistIds), [10, 11, 12]);
  });

  test("the album artist of a favorite's album passes, though not credited on it", () => {
    const owners = favoriteOwners([starred(1, [11])], [album(1, [20, 21]), album(2, [30])]);
    assert.deepEqual(sorted(owners.artistIds), [11, 20, 21]);
  });

  test("an artist with no favorite doesn't pass, even with an album in the Library", () => {
    const owners = favoriteOwners([starred(1, [10])], [album(1, [10]), album(2, [30])]);
    assert.equal(owners.artistIds.has(30), false);
  });

  test("a favorite without a file adds nothing", () => {
    const owners = favoriteOwners(
      [{ source: "stream" }, { source: "unsearched" }, { source: "unavailable" }],
      [album(1, [10])],
    );
    assert.deepEqual(sorted(owners.albumIds), []);
    assert.deepEqual(sorted(owners.artistIds), []);
  });

  test("no favorites: nothing passes", () => {
    const owners = favoriteOwners([], [album(1, [10])]);
    assert.equal(owners.albumIds.size + owners.artistIds.size, 0);
  });
});

describe("narrowToFavorites", () => {
  const items = [{ id: 3 }, { id: 1 }, { id: 2 }];

  test("leaves the items with a favorite, in their order", () => {
    assert.deepEqual(narrowToFavorites(items, new Set([2, 3])), [{ id: 3 }, { id: 2 }]);
  });

  test("leaves nothing when no item has a favorite", () => {
    assert.deepEqual(narrowToFavorites(items, new Set()), []);
  });

  test("keeps the whole list while the favorites aren't read", () => {
    assert.equal(narrowToFavorites(items, null), items);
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
