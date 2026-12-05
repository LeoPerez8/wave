import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  djAlbumTile,
  djArtistTile,
  djClearSelection,
  djGridCandidates,
  djOpened,
  djReopened,
  djSearchTiles,
  type DjTile,
  type TasteProfile,
} from "./index.ts";

const taste: TasteProfile = {
  at: 0,
  songs: new Map(),
  artists: new Map([["portishead" as never, 1]]),
  genres: new Map(),
};

describe("DJ is artists only", () => {
  test("its grid has no albums or genre tiles", () => {
    const tiles = djGridCandidates({
      artists: [{ id: 1, name: "Portishead" }],
      taste,
      graph: null,
      albums: [{ title: "Dummy", artist: "Portishead" }],
    });

    assert.ok(tiles.length > 0);
    assert.ok(tiles.every((tile) => tile.kind === "artist"));
  });

  test("search results include artists only", () => {
    const tiles = djSearchTiles({
      artists: [{ name: "Portishead" }],
      albums: [{ title: "Dummy", artist: "Portishead" }],
    });

    assert.deepEqual(
      tiles.map((tile) => tile.name),
      ["Portishead"],
    );
    assert.ok(tiles.every((tile) => tile.kind === "artist"));
  });

  test("a remembered album reopens as its artist and a remembered genre is dropped", () => {
    const album = djAlbumTile({ title: "Dummy", artist: "Portishead" })!;
    const genre = {
      kind: "genre",
      key: "genre:rock" as DjTile["key"],
      libraryId: null,
      name: "Rock",
      family: "rock",
      artists: [],
      opens: [],
    } as const satisfies DjTile;

    const reopened = djReopened({ grid: [djArtistTile("Air")!], remembered: [album, genre] });

    assert.deepEqual(
      reopened.selected.map((key) => reopened.tiles.find((tile) => tile.key === key)),
      [djArtistTile("Portishead")],
    );
  });

  test("Clear removes every selected artist and keeps the grid", () => {
    const grid = [djArtistTile("Air")!, djArtistTile("Portishead")!];
    const selected = { ...djOpened(grid), selected: [grid[0]!.key, grid[1]!.key] };

    assert.deepEqual(djClearSelection(selected), { ...selected, selected: [] });
    assert.deepEqual(djClearSelection(djOpened(grid)), djOpened(grid));
  });
});
