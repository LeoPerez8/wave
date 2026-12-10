import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { artistTabItems, type ArtistTabsInput } from "./index.ts";

/** A page with the artist's songs, a Popular list known, nothing found, settled, nothing in About. */
const page = (
  over: Partial<ArtistTabsInput<string, string, { description: string }>> = {},
): ArtistTabsInput<string, string, { description: string }> => ({
  chosen: "popular",
  songs: ["t1", "t2", "t3"],
  popularKnown: true,
  found: null,
  settled: true,
  about: null,
  similar: [],
  shows: false,
  stats: false,
  ...over,
});

/** The tabs the bar offers for a page with [over]. */
const tabsOf = (over: Parameters<typeof page>[0]) =>
  artistTabItems(page(over)).tabs.map(({ tab }) => tab);

describe("artistTabItems", () => {
  test("Popular opens on Find and the sort, then every song in order, and plays them all", () => {
    const view = artistTabItems(page());
    assert.equal(view.tab, "popular");
    assert.deepEqual(view.items, [
      { type: "find" },
      { type: "song", song: "t1", index: 0 },
      { type: "song", song: "t2", index: 1 },
      { type: "song", song: "t3", index: 2 },
    ]);
    assert.deepEqual(view.play, ["t1", "t2", "t3"]);
  });

  describe("which tabs show", () => {
    test("the first tab reads Popular while YouTube Music's list is known", () => {
      assert.deepEqual(artistTabItems(page()).tabs, [{ tab: "popular", label: "popular" }]);
    });

    test("with no Popular list the first tab reads Songs and holds the songs", () => {
      const view = artistTabItems(page({ popularKnown: false }));
      assert.deepEqual(view.tabs, [{ tab: "popular", label: "songs" }]);
      assert.deepEqual(
        view.items.filter((item) => item.type === "song").map((item) => item.song),
        ["t1", "t2", "t3"],
      );
    });

    test("About shows when it has anything: a description, shows, stats or similar artists", () => {
      assert.deepEqual(tabsOf({ about: { description: "Formed in 1992." } }), ["popular", "about"]);
      assert.deepEqual(tabsOf({ shows: true }), ["popular", "about"]);
      assert.deepEqual(tabsOf({ stats: true }), ["popular", "about"]);
      assert.deepEqual(tabsOf({ similar: ["a1"] }), ["popular", "about"]);
    });

    test("About is left out with nothing in it, a blank description included", () => {
      const view = artistTabItems(page({ about: { description: "  " } }));
      assert.deepEqual(
        view.tabs.map(({ tab }) => tab),
        ["popular"],
      );
    });

    test("a tab chosen that isn't offered falls back to the first", () => {
      const view = artistTabItems(page({ chosen: "about" }));
      assert.equal(view.tab, "popular");
      assert.equal(view.items[0]?.type, "find");
    });
  });

  describe("About", () => {
    test("the description, then Shows, Stats and Fans might also like, playing Popular's songs", () => {
      const about = { description: "Formed in 1992." };
      const view = artistTabItems(
        page({ chosen: "about", about, shows: true, stats: true, similar: ["a1", "a2"] }),
      );
      assert.equal(view.tab, "about");
      assert.deepEqual(view.items, [
        { type: "about", about },
        { type: "shows" },
        { type: "stats" },
        { type: "section", label: "fansAlsoLike" },
        { type: "similar", artists: ["a1", "a2"] },
      ]);
      assert.deepEqual(view.play, ["t1", "t2", "t3"]);
    });

    test("each part is left out on its own when the artist has none of it", () => {
      const view = artistTabItems(
        page({ chosen: "about", about: { description: "" }, stats: true }),
      );
      assert.deepEqual(view.items, [{ type: "stats" }]);
    });

    test("Find's query doesn't narrow About", () => {
      const view = artistTabItems(page({ chosen: "about", stats: true, found: [] }));
      assert.deepEqual(view.items, [{ type: "stats" }]);
      assert.deepEqual(view.play, ["t1", "t2", "t3"]);
    });
  });

  describe("Find in artist", () => {
    test("narrows Popular to the songs found, each keeping its place, under the field", () => {
      const view = artistTabItems(page({ found: [2, 0] }));
      assert.deepEqual(view.items, [
        { type: "find" },
        { type: "song", song: "t3", index: 2 },
        { type: "song", song: "t1", index: 0 },
      ]);
      // A tap on a song found plays the tab's whole list from it.
      assert.deepEqual(view.play, ["t1", "t2", "t3"]);
    });

    test("a query that finds nothing says No songs match", () => {
      assert.deepEqual(artistTabItems(page({ found: [] })).items, [
        { type: "find" },
        { type: "noMatch" },
      ]);
    });
  });

  describe("while YouTube Music's songs are asked", () => {
    test("skeleton rows follow the Library's songs", () => {
      assert.deepEqual(artistTabItems(page({ songs: ["t1"], settled: false })).items, [
        { type: "find" },
        { type: "song", song: "t1", index: 0 },
        { type: "skeletons" },
      ]);
    });

    test("a query that finds nothing yet waits on the skeletons, not No songs match", () => {
      assert.deepEqual(artistTabItems(page({ found: [], settled: false })).items, [
        { type: "find" },
        { type: "skeletons" },
      ]);
    });
  });
});
