import assert from "node:assert/strict";
import { test } from "node:test";

import { searchLeadSong } from "./index.ts";

const noLead = { song: null, foldsSongs: false };

test("a lone song result that is the Top Result's own track shows once, as the lead", () => {
  assert.deepEqual(
    searchLeadSong({ filtered: false, top: "library:7", songs: ["library:7"], songTotal: 1 }),
    { song: "library:7", foldsSongs: true },
  );
});

test("a lone song result that isn't the Top Result's track keeps the Songs group", () => {
  assert.deepEqual(
    searchLeadSong({ filtered: false, top: "library:7", songs: ["library:8"], songTotal: 1 }),
    noLead,
  );
});

test("several song results keep the Songs group", () => {
  assert.deepEqual(
    searchLeadSong({
      filtered: false,
      top: "library:7",
      songs: ["library:7", "yt:abc"],
      songTotal: 2,
    }),
    noLead,
  );
});

test("a Songs group that lists one of more songs (capped) isn't a lone song", () => {
  assert.deepEqual(
    searchLeadSong({ filtered: false, top: "library:7", songs: ["library:7"], songTotal: 3 }),
    noLead,
  );
});

test("filtered searches keep the full list", () => {
  assert.deepEqual(
    searchLeadSong({ filtered: true, top: "library:7", songs: ["library:7"], songTotal: 1 }),
    noLead,
  );
});

test("a Top Result that isn't a song leads nothing", () => {
  assert.deepEqual(
    searchLeadSong({ filtered: false, top: null, songs: ["library:7"], songTotal: 1 }),
    noLead,
  );
});

test("late songs don't take the lead from under the finger: the held lead stays, Songs shows", () => {
  const shown = {
    filtered: false,
    top: "library:7",
    songs: ["library:7", "yt:abc", "yt:def"],
    songTotal: 3,
  };
  assert.deepEqual(searchLeadSong(shown, "library:7"), { song: "library:7", foldsSongs: false });
});

test("a held lead that is still the only song keeps the Songs group folded", () => {
  assert.deepEqual(
    searchLeadSong(
      { filtered: false, top: "library:7", songs: ["library:7"], songTotal: 1 },
      "library:7",
    ),
    { song: "library:7", foldsSongs: true },
  );
});

test("a held lead goes once the Top Result is another track, or pills filter", () => {
  const songs = ["library:7", "yt:abc"];
  assert.deepEqual(
    searchLeadSong({ filtered: false, top: "yt:abc", songs, songTotal: 2 }, "library:7"),
    noLead,
  );
  assert.deepEqual(
    searchLeadSong({ filtered: true, top: "library:7", songs, songTotal: 2 }, "library:7"),
    noLead,
  );
});
