import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  artistTabBarPinned,
  artistTabOpening,
  artistTabScroll,
  artistTabsMinHeight,
  chooseArtistTab,
  settleArtistTabSwipe,
  type ArtistTab,
} from "./index.ts";

/** A page whose tab bar starts 400dp down its list, under an 80dp Back bar. */
const place = { barTop: 400, headerHeight: 80 };

describe("artistTabBarPinned", () => {
  test("the bar pins once the list has scrolled it up to Back's bar, not before", () => {
    assert.equal(artistTabBarPinned({ ...place, scroll: 0 }), false);
    assert.equal(artistTabBarPinned({ ...place, scroll: 319 }), false);
    assert.equal(artistTabBarPinned({ ...place, scroll: 320 }), true);
    assert.equal(artistTabBarPinned({ ...place, scroll: 2000 }), true);
  });

  test("a bar not yet measured never pins, however far the list has scrolled", () => {
    assert.equal(artistTabBarPinned({ barTop: 0, headerHeight: 80, scroll: 500 }), false);
  });
});

describe("artistTabOpening", () => {
  test("a tab chosen while the bar is pinned opens at its top, right under the pinned bar", () => {
    assert.equal(artistTabOpening({ ...place, scroll: 1500 }), 320);
    assert.equal(artistTabOpening({ ...place, scroll: 320 }), 320);
  });

  test("a tab chosen with the bar in the page's head opens where the page is", () => {
    assert.equal(artistTabOpening({ ...place, scroll: 0 }), null);
    assert.equal(artistTabOpening({ ...place, scroll: 200 }), null);
    assert.equal(artistTabOpening({ barTop: 0, headerHeight: 80, scroll: 900 }), null);
  });
});

describe("artistTabScroll", () => {
  test("Find's row, 200dp into the tab, goes right under the pinned bar, and the list has room for it", () => {
    assert.equal(artistTabScroll(place, 200), 520);
    assert.equal(artistTabsMinHeight({ ...place, viewportHeight: 800, under: 200 }), 1320);
  });

  test("nothing scrolls until the bar is measured", () => {
    assert.equal(artistTabScroll({ barTop: 0, headerHeight: 80 }, 200), null);
  });
});

describe("artistTabsMinHeight", () => {
  test("the list is tall enough for a short tab to open right under the pinned bar", () => {
    // 320dp scrolls the bar under Back, and a screen's height follows it.
    assert.equal(artistTabsMinHeight({ ...place, viewportHeight: 800 }), 1120);
  });

  test("until the bar is measured the list keeps its own height", () => {
    assert.equal(
      artistTabsMinHeight({ barTop: 0, headerHeight: 80, viewportHeight: 800 }),
      undefined,
    );
  });
});

describe("settleArtistTabSwipe", () => {
  const tabs: readonly ArtistTab[] = ["popular", "discography", "about"];
  const swipe = (from: ArtistTab, translationX: number, velocityX = 0) =>
    settleArtistTabSwipe({ tabs, from, translationX, velocityX, width: 400 });

  test("a swipe left moves to the next tab, a swipe right to the previous one", () => {
    assert.equal(swipe("popular", -200), "discography");
    assert.equal(swipe("discography", -200), "about");
    assert.equal(swipe("about", 200), "discography");
    assert.equal(swipe("discography", 200), "popular");
  });

  test("a short quick flick moves too, a short slow drag stays", () => {
    assert.equal(swipe("popular", -40, -900), "discography");
    assert.equal(swipe("popular", -40, -100), "popular");
  });

  test("a flick back against the drag stays", () => {
    assert.equal(swipe("popular", -300, 900), "popular");
  });

  test("past the first or the last tab there's nowhere to go", () => {
    assert.equal(swipe("popular", 300), "popular");
    assert.equal(swipe("about", -300), "about");
  });

  test("a tab no longer offered settles on the first", () => {
    assert.equal(
      settleArtistTabSwipe({
        tabs: ["popular"],
        from: "about",
        translationX: 0,
        velocityX: 0,
        width: 400,
      }),
      "popular",
    );
  });
});

describe("chooseArtistTab", () => {
  const typed = { tab: "popular", query: "hello" } as const;

  test("changing tabs clears Find's query and ends the selection", () => {
    const change = chooseArtistTab(typed, "inLibrary", { ...place, scroll: 0 });
    assert.deepEqual(change, {
      visit: { tab: "inLibrary", query: "" },
      opening: null,
      endsSelection: true,
    });
  });

  test("a tab chosen while the bar is pinned opens at its top, its Find empty", () => {
    assert.deepEqual(chooseArtistTab(typed, "discography", { ...place, scroll: 1500 }), {
      visit: { tab: "discography", query: "" },
      opening: 320,
      endsSelection: true,
    });
  });

  test("choosing the tab already shown keeps the query, the selection and the scroll", () => {
    assert.deepEqual(chooseArtistTab(typed, "popular", { ...place, scroll: 1500 }), {
      visit: typed,
      opening: null,
      endsSelection: false,
    });
  });
});
