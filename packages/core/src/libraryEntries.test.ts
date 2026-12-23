import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  editLibraryEntries,
  hiddenLibraryEntries,
  libraryEntryHolds,
  parseLibraryEntries,
  storedLibraryEntries,
  type LibraryEntryId,
} from "./index.ts";

const ALL: readonly LibraryEntryId[] = [
  "playlists",
  "artists",
  "albums",
  "songs",
  "genres",
  "favorites",
  "recognized",
  "followed",
];

describe("the Library's arrangement", () => {
  test("shows every entry in the default order until it's arranged, and stores nothing for that", () => {
    assert.deepEqual(parseLibraryEntries(null), ALL);
    assert.equal(storedLibraryEntries(ALL), null);
  });

  test("anything unreadable is the default", () => {
    for (const stored of ["", "nope", "[]", "{}", '{"shown":"albums"}'])
      assert.deepEqual(parseLibraryEntries(stored), ALL, stored);
  });

  test("keeps the owner's order and hidden entries across a restart", () => {
    const shown: readonly LibraryEntryId[] = ["songs", "playlists", "followed"];
    assert.deepEqual(parseLibraryEntries(storedLibraryEntries(shown)), shown);
  });

  test("every entry can be hidden, and stays hidden", () => {
    assert.deepEqual(parseLibraryEntries(storedLibraryEntries([])), []);
    assert.deepEqual(hiddenLibraryEntries([]), ALL);
  });

  test("leaves out unknown entries and repeats", () => {
    const stored = JSON.stringify({
      shown: ["songs", "folders", "songs", 3, "albums"],
      hidden: ["playlists", "artists", "genres", "favorites", "recognized", "followed"],
    });
    assert.deepEqual(parseLibraryEntries(stored), ["songs", "albums"]);
  });

  test("an entry newer than the arrangement joins after the one it follows, on top when none shows", () => {
    const stored = JSON.stringify({
      shown: ["songs", "albums"],
      hidden: ["artists", "genres", "favorites", "followed"],
    });
    assert.deepEqual(parseLibraryEntries(stored), ["playlists", "songs", "recognized", "albums"]);
  });
});

describe("Edit Library", () => {
  test("hides, shows at the bottom and moves an entry", () => {
    const hidden = editLibraryEntries(ALL, { remove: "artists" });
    assert.deepEqual(hiddenLibraryEntries(hidden), ["artists"]);
    const back = editLibraryEntries(hidden, { add: "artists" });
    assert.equal(back.at(-1), "artists");
    assert.deepEqual(editLibraryEntries(back, { add: "artists" }), back);
    assert.deepEqual(
      editLibraryEntries(["playlists", "albums", "songs"], { move: { from: 2, to: 0 } }),
      ["songs", "playlists", "albums"],
    );
  });
});

describe("libraryEntryHolds", () => {
  const counts = { playlists: 0, artists: 3, albums: 0, songs: 5, genres: 0, favorites: 2 };
  const holding = (held: Parameters<typeof libraryEntryHolds>[1]) =>
    ALL.filter((id) => libraryEntryHolds(id, held));

  test("leaves out the entries counting 0, but never Playlists or Followed artists", () => {
    assert.deepEqual(holding({ counts, recognized: 0 }), [
      "playlists",
      "artists",
      "songs",
      "favorites",
      "followed",
    ]);
  });

  test("an entry comes back once it counts something", () => {
    const held = holding({ counts: { ...counts, genres: 1 }, recognized: 1 });
    assert.ok(held.includes("genres") && held.includes("recognized"));
  });

  test("holds every section until the counts answer", () => {
    assert.deepEqual(
      holding({ counts: undefined, recognized: 0 }),
      ALL.filter((id) => id !== "recognized"),
    );
  });
});
