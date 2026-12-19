import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  editStoredHomeArrangement,
  HOME_SECTIONS,
  parseHomeArrangement,
  readHomeArrangementEdit,
  storedHomeArrangement,
} from "./index.ts";

const read = (value: string | null): Record<string, unknown> =>
  JSON.parse(value ?? "null") as Record<string, unknown>;

describe("editing the stored Home arrangement", () => {
  test("is the edit the arrangement rules make", () => {
    const edited = editStoredHomeArrangement(null, { remove: "favorites" });
    assert.deepEqual(parseHomeArrangement(edited).sections, [
      "new-releases",
      "upcoming-shows",
      "dj",
      "magic-queue",
      "artist-mixes",
      "in-your-orbit",
      "made-for-you",
      "other-orbits",
      "from-your-library",
      "community-playlists",
      "recently-added",
      "recently-played",
      "most-played",
      "most-played-albums",
      "most-played-artists",
      "stats",
    ]);
    assert.deepEqual(read(edited).hidden, ["favorites"]);
  });

  test("stores the section edit, and stores nothing when the default is restored", () => {
    const hidden = editStoredHomeArrangement(null, { remove: "stats" });
    assert.equal(editStoredHomeArrangement(hidden, { add: "stats" }), null);
  });

  test("flattens the legacy Discover rows when the owner first edits the arrangement", () => {
    const legacy = JSON.stringify({
      shown: ["favorites", "discover", "stats"],
      hidden: [
        "new-releases",
        "upcoming-shows",
        "dj",
        "in-your-orbit",
        "made-for-you",
        "other-orbits",
        "from-your-library",
        "community-playlists",
        "recently-added",
        "recently-played",
        "most-played",
        "most-played-albums",
        "most-played-artists",
      ],
      discover: { shown: ["artist-mixes", "magic-queue"], hidden: ["genre-mixes"] },
    });
    const edited = editStoredHomeArrangement(legacy, { remove: "stats" });
    assert.deepEqual(read(edited).shown, ["favorites", "artist-mixes", "magic-queue"]);
    assert.equal("discover" in read(edited), false);
  });

  test("keeps a section this Wave doesn't know in its place when another section moves", () => {
    const before = JSON.stringify({
      shown: ["favorites", "karaoke", "most-played", "stats"],
      hidden: HOME_SECTIONS.map(({ id }) => id).filter(
        (id) => !["favorites", "most-played", "stats"].includes(id),
      ),
    });
    const moved = editStoredHomeArrangement(before, { move: { from: 2, to: 0 } });
    assert.deepEqual(read(moved).shown, ["stats", "favorites", "karaoke", "most-played"]);
  });

  test("keeps an unknown section where it was when the one before it is removed", () => {
    const before = JSON.stringify({
      shown: ["favorites", "karaoke", "stats"],
      hidden: HOME_SECTIONS.map(({ id }) => id).filter(
        (id) => !["favorites", "stats"].includes(id),
      ),
    });
    assert.deepEqual(read(editStoredHomeArrangement(before, { remove: "favorites" })).shown, [
      "karaoke",
      "stats",
    ]);
    assert.deepEqual(read(editStoredHomeArrangement(before, { remove: "stats" })).shown, [
      "favorites",
      "karaoke",
    ]);
  });

  test("uses the free sections as anchors for an unknown section after an edit", () => {
    const before = JSON.stringify({
      shown: ["favorites", "magic-queue", "karaoke", "artist-mixes", "stats"],
      hidden: HOME_SECTIONS.map(({ id }) => id).filter(
        (id) => !["favorites", "magic-queue", "artist-mixes", "stats"].includes(id),
      ),
      density: "compact",
    });
    const edited = read(editStoredHomeArrangement(before, { move: { from: 3, to: 0 } }));
    assert.deepEqual(edited.shown, [
      "stats",
      "favorites",
      "magic-queue",
      "karaoke",
      "artist-mixes",
    ]);
  });

  test("keeps unknown hidden sections and unrelated fields while flattening old row metadata", () => {
    const before = JSON.stringify({
      shown: ["favorites"],
      hidden: [
        ...HOME_SECTIONS.map(({ id }) => id).filter((id) => !["favorites"].includes(id)),
        "karaoke",
      ],
      density: "compact",
    });
    const withLegacyRows = JSON.stringify({
      ...JSON.parse(before),
      discover: { shown: ["magic-queue", "mood-mixes", "genre-mixes"], hidden: ["artist-mixes"] },
    });
    const edited = read(editStoredHomeArrangement(withLegacyRows, { add: "stats" }));
    assert.deepEqual(edited.shown, ["favorites", "stats"]);
    assert.ok((edited.hidden as string[]).includes("karaoke"));
    assert.equal(edited.density, "compact");
    assert.equal("discover" in edited, false);
  });

  test("a saved section order reads back as itself", () => {
    const stored = storedHomeArrangement({
      sections: ["stats", "favorites", "magic-queue"],
      discoverRows: ["magic-queue"],
    });
    assert.deepEqual(parseHomeArrangement(stored).sections, ["stats", "favorites", "magic-queue"]);
  });

  test("keeps an unknown section even when the edit leaves the known sections in default order", () => {
    const base = parseHomeArrangement(null);
    const before = JSON.stringify({
      shown: [...base.sections.filter((id) => id !== "stats"), "karaoke"],
      hidden: ["stats"],
    });
    const edited = editStoredHomeArrangement(before, { add: "stats" });
    assert.deepEqual(read(edited).shown, [
      ...base.sections.filter((id) => id !== "stats"),
      "karaoke",
      "stats",
    ]);
  });
});

describe("an edit sent to the process that keeps the arrangement", () => {
  test("accepts section changes and positions", () => {
    assert.deepEqual(readHomeArrangementEdit({ remove: "stats" }), { remove: "stats" });
    assert.deepEqual(readHomeArrangementEdit({ add: "artist-mixes" }), { add: "artist-mixes" });
    assert.deepEqual(readHomeArrangementEdit({ move: { from: 2, to: 0 }, extra: 1 }), {
      move: { from: 2, to: 0 },
    });
  });

  test("refuses legacy Discover row edits, Genre mixes and invalid sections or positions", () => {
    for (const value of [
      null,
      "remove",
      [],
      {},
      { remove: "karaoke" },
      { add: "genre-mixes" },
      { add: 3 },
      { move: { from: -1, to: 0 } },
      { move: { from: 0.5, to: 0 } },
      { move: { from: 0 } },
      { discover: { remove: "magic-queue" } },
    ])
      assert.equal(readHomeArrangementEdit(value), null, JSON.stringify(value));
  });
});
