import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The label heads of Search, a Stats ranking, an album, Listening history and DJ (#1959,
// DESIGN.md › Reading order): each is a TalkBack heading, 8dp over its group, and a text
// action beside it is in the secondary tone so the head leads.

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("every label head on these screens is a heading to TalkBack", () => {
  assert.match(
    read("app/(tabs)/search.tsx"),
    /<CatalogLine header>\{strings\.playbackText\.recentSearches\}/,
  );
  assert.match(read("search/SearchResultsList.tsx"), /<CatalogLine header>\{item\.label\}/);
  assert.match(
    read("app/library/stats/[ranking].tsx"),
    /<CatalogLine header>\{strings\.stats\.periods/,
  );
  assert.match(read("app/settings/history.tsx"), /<CatalogLine header>\{item\.title\}/);
  assert.match(read("dj/DjSelection.tsx"), /<CatalogLine header>\{strings\.dj\.selection/);
  assert.match(read("dj/DjSearch.tsx"), /<CatalogLine header>\{strings\.playbackText\.artists\}/);
  assert.match(read("songs/SongList.tsx"), /accessibilityRole=\{shown\.accessibilityRole\}/);
});

test("Clear beside Recent searches and beside Your selection is in the secondary tone", () => {
  assert.match(
    read("app/(tabs)/search.tsx"),
    /label=\{strings\.playbackText\.clear\}\s+tone="secondary"/,
  );
  assert.match(read("dj/DjSelection.tsx"), /label=\{strings\.dj\.clear\}\s+tone="secondary"/);
});

test("a search result head is its 40dp lead-in, its 16dp line and 8dp over its group", () => {
  const list = read("search/SearchResultsList.tsx");
  assert.match(list, /const HEADING = CELL \* 8;/);
  assert.match(list, /height: HEIGHT\.heading, paddingBottom: CELL \}/);
});
