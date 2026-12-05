import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  catalogueOf,
  editHomeArrangement,
  HOME_SECTIONS,
  hiddenHomeSections,
  homeItems,
  homeSectionTitle,
  parseHomeArrangement,
  storedHomeArrangement,
  type HomeArrangement,
} from "./index.ts";

const DEFAULT = HOME_SECTIONS.map(({ id }) => id);
const arrangement = (sections: HomeArrangement["sections"]): HomeArrangement => ({
  sections,
  discoverRows: sections.filter(
    (id): id is "magic-queue" | "artist-mixes" => id === "magic-queue" || id === "artist-mixes",
  ),
});

describe("Home sections", () => {
  test("catalogues Magic Queue and Artist mixes as independent carousel sections", () => {
    assert.deepEqual(DEFAULT.slice(0, 6), [
      "new-releases",
      "upcoming-shows",
      "dj",
      "magic-queue",
      "artist-mixes",
      "in-your-orbit",
    ]);
    assert.equal(DEFAULT.includes("discover" as never), false);
    assert.equal(DEFAULT.includes("genre-mixes" as never), false);
    assert.equal(homeSectionTitle("magic-queue"), "Magic Queue");
    assert.equal(homeSectionTitle("artist-mixes", catalogueOf("pt-BR")), "Mixes de artistas");
  });

  test("a fresh install shows the whole section catalogue", () => {
    assert.deepEqual(parseHomeArrangement(null).sections, DEFAULT);
  });

  test("splits legacy Discover at its saved place in the order its visible rows had", () => {
    const stored = JSON.stringify({
      shown: ["favorites", "discover", "stats"],
      hidden: DEFAULT.filter(
        (id) => !["favorites", "stats", "magic-queue", "artist-mixes"].includes(id),
      ),
      discover: { shown: ["artist-mixes", "magic-queue"], hidden: ["genre-mixes"] },
    });
    assert.deepEqual(parseHomeArrangement(stored).sections, [
      "favorites",
      "artist-mixes",
      "magic-queue",
      "stats",
    ]);
  });

  test("keeps both sections hidden when legacy Discover was hidden", () => {
    const stored = JSON.stringify({
      shown: ["favorites", "stats"],
      hidden: [...DEFAULT.filter((id) => !["favorites", "stats"].includes(id)), "discover"],
      discover: { shown: ["artist-mixes", "magic-queue"], hidden: ["genre-mixes"] },
    });
    assert.deepEqual(parseHomeArrangement(stored).sections, ["favorites", "stats"]);
  });

  test("drops Genre mixes from the migrated sections, including when it was the only row", () => {
    const shown = JSON.stringify({
      shown: ["favorites", "discover", "stats"],
      hidden: DEFAULT.filter(
        (id) => !["favorites", "stats", "magic-queue", "artist-mixes"].includes(id),
      ),
      discover: { shown: ["genre-mixes"], hidden: ["magic-queue", "artist-mixes"] },
    });
    assert.deepEqual(parseHomeArrangement(shown).sections, ["favorites", "stats"]);
  });

  test("legacy Discover without row metadata restores both supported rows", () => {
    const stored = JSON.stringify({
      shown: ["favorites", "discover", "stats"],
      hidden: DEFAULT.filter(
        (id) => !["favorites", "stats", "magic-queue", "artist-mixes"].includes(id),
      ),
    });
    assert.deepEqual(parseHomeArrangement(stored).sections, [
      "favorites",
      "magic-queue",
      "artist-mixes",
      "stats",
    ]);
  });

  test("keeps a free section's new order and hidden state after saving", () => {
    const original = parseHomeArrangement(null);
    const moved = editHomeArrangement(original, { move: { from: 4, to: 1 } });
    assert.deepEqual(moved.sections.slice(0, 5), [
      "new-releases",
      "artist-mixes",
      "upcoming-shows",
      "dj",
      "magic-queue",
    ]);
    const hidden = editHomeArrangement(editHomeArrangement(moved, { remove: "magic-queue" }), {
      remove: "artist-mixes",
    });
    const stored = storedHomeArrangement(hidden);
    assert.deepEqual(parseHomeArrangement(stored), hidden);
    assert.ok(hiddenHomeSections(hidden).includes("magic-queue"));
    assert.ok(hiddenHomeSections(hidden).includes("artist-mixes"));
    assert.equal(storedHomeArrangement(parseHomeArrangement(null)), null);
  });

  test("adds each free section at the bottom after it was hidden", () => {
    const hidden = editHomeArrangement(
      editHomeArrangement(parseHomeArrangement(null), { remove: "magic-queue" }),
      { remove: "artist-mixes" },
    );
    const restored = editHomeArrangement(editHomeArrangement(hidden, { add: "magic-queue" }), {
      add: "artist-mixes",
    });
    assert.deepEqual(restored.sections.slice(-2), ["magic-queue", "artist-mixes"]);
  });

  test("the empty Library lists the available queue and Artist mixes shelves", () => {
    assert.deepEqual(
      homeItems(parseHomeArrangement(null), { nothingPlayed: true, empty: true }).slice(0, 5),
      [
        { section: "new-releases" },
        { section: "upcoming-shows" },
        { section: "dj" },
        { section: "magic-queue" },
        { section: "artist-mixes" },
      ],
    );
  });

  test("the first-play hint remains before the first section fed by plays", () => {
    assert.deepEqual(
      homeItems(arrangement(["artist-mixes", "in-your-orbit"]), { nothingPlayed: true }),
      [{ section: "artist-mixes" }, "play-hint", { section: "in-your-orbit" }],
    );
  });
});
