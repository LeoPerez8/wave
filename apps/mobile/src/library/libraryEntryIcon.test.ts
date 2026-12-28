import assert from "node:assert/strict";
import { test } from "node:test";

import { libraryEntryIcon } from "./libraryEntryIcon.ts";

test("each Library category keeps its own icon identity", () => {
  assert.deepEqual(
    (
      [
        "playlists",
        "artists",
        "albums",
        "songs",
        "genres",
        "favorites",
        "recognized",
        "followed",
      ] as const
    ).map(libraryEntryIcon),
    ["playlists", "artists", "albums", "songs", "genres", "favorites", "songs", "artists"],
  );
});
