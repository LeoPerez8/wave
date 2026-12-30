import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  djAlbumTile,
  djArtistTile,
  djClearSelection,
  djOpened,
  djReopened,
  djSelectionRestored,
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

  test("Undo of Clear selects its artists again in order, one a refresh took from the grid too", () => {
    const [air, portishead, burial] = ["Air", "Portishead", "Burial"].map((name) =>
      djArtistTile(name)!,
    ) as [DjTile, DjTile, DjTile];
    const rows = [{ of: air.key, after: air.key, waiting: 0, opened: [] }];
    const now = { ...djOpened([burial, air]), rows };

    assert.deepEqual(djSelectionRestored(now, [portishead, air]), {
      tiles: [portishead, burial, air],
      selected: [portishead.key, air.key],
      rows,
    });
    const picked = { ...now, selected: [burial.key] };
    assert.equal(djSelectionRestored(picked, [portishead, air]), picked);
    assert.equal(djSelectionRestored(now, []), now);
  });
});
