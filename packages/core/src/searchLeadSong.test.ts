import assert from "node:assert/strict";
import { test } from "node:test";

import { searchLeadSong } from "./index.ts";

test("a lone song result that is the Top Result's own track shows once, as the lead", () => {
  assert.equal(
    searchLeadSong({ filtered: false, top: "library:7", songs: ["library:7"], songTotal: 1 }),
    "library:7",
  );
});

test("a lone song result that isn't the Top Result's track keeps the Songs group", () => {
  assert.equal(
    searchLeadSong({ filtered: false, top: "library:7", songs: ["library:8"], songTotal: 1 }),
    null,
  );
});

test("several song results keep the Songs group", () => {
  assert.equal(
    searchLeadSong({
      filtered: false,
      top: "library:7",
      songs: ["library:7", "yt:abc"],
      songTotal: 2,
    }),
    null,
  );
});

test("a Songs group that lists one of more songs (capped) isn't a lone song", () => {
  assert.equal(
    searchLeadSong({ filtered: false, top: "library:7", songs: ["library:7"], songTotal: 3 }),
    null,
  );
});

test("filtered searches keep the full list", () => {
  assert.equal(
    searchLeadSong({ filtered: true, top: "library:7", songs: ["library:7"], songTotal: 1 }),
    null,
  );
});

test("a Top Result that isn't a song leads nothing", () => {
  assert.equal(
    searchLeadSong({ filtered: false, top: null, songs: ["library:7"], songTotal: 1 }),
    null,
  );
});

test("late songs don't take the lead from under the finger: the held lead stays", () => {
  const shown = {
    filtered: false,
    top: "library:7",
    songs: ["library:7", "yt:abc", "yt:def"],
    songTotal: 3,
  };
  assert.equal(searchLeadSong(shown, "library:7"), "library:7");
});

test("a held lead goes once the Top Result is another track, or pills filter", () => {
  const songs = ["library:7", "yt:abc"];
  assert.equal(
    searchLeadSong({ filtered: false, top: "yt:abc", songs, songTotal: 2 }, "library:7"),
    null,
  );
  assert.equal(
    searchLeadSong({ filtered: true, top: "library:7", songs, songTotal: 2 }, "library:7"),
    null,
  );
});
