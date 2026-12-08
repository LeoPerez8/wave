import assert from "node:assert/strict";
import { test } from "node:test";

import { followShownTab, searchShown, searchRequestedFromOutside } from "./searchShown.ts";

// The tab bar takes Search's shape while Search shows (#1936), with a round pill leading back to
// the tab shown before it. Which tab that is, on the bar, is Core's `searchBar`; this is what the
// app tells it.

test("Search shown from a tab remembers that tab", () => {
  followShownTab("playlists");
  followShownTab("search");
  assert.deepEqual(searchShown.get(), { shown: true, before: "playlists" });
  followShownTab("index");
  assert.equal(searchShown.get().shown, false);
});

test("Search reached by a request from elsewhere has no tab before it", () => {
  followShownTab("library");
  searchRequestedFromOutside();
  followShownTab("search");
  assert.deepEqual(searchShown.get(), { shown: true, before: null });
  followShownTab("library");
});

test("a request while Search already shows doesn't count against the next visit", () => {
  followShownTab("search");
  searchRequestedFromOutside();
  followShownTab("albums");
  followShownTab("search");
  assert.deepEqual(searchShown.get(), { shown: true, before: "albums" });
  followShownTab("albums");
});

test("a screen pushed over the tabs leaves the bar's shape as it was", () => {
  followShownTab("index");
  followShownTab("search");
  const before = searchShown.get();
  let changes = 0;
  const stop = searchShown.subscribe(() => changes++);
  followShownTab(null);
  followShownTab("search");
  stop();
  assert.equal(changes, 0);
  assert.equal(searchShown.get(), before);
  followShownTab("index");
});
