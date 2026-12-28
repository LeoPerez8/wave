import assert from "node:assert/strict";
import { test } from "node:test";

import { playlistBrowseTabs } from "./playlistBrowseTabs.ts";

test("the playlist browser offers personal playlists before smart playlists", () => {
  assert.deepEqual(playlistBrowseTabs({ personal: "Your playlists", smart: "Smart playlists" }), [
    { id: "personal", label: "Your playlists" },
    { id: "smart", label: "Smart playlists" },
  ]);
});
