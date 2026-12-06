import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  djAlbumTile,
  djArtistTile,
  djClearSelection,
  djOpened,
  djReopened,
  type DjTile,
} from "./index.ts";

describe("DJ is artists only", () => {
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
