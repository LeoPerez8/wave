import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// The label heads of Search, a Stats ranking, an album, Listening history and DJ (#1959,
// DESIGN.md › Reading order): each is a TalkBack heading, 8dp over its group, and a text
// action beside it is in the secondary tone so the head leads.

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("every label head on these screens is a heading to TalkBack", () => {
  assert.match(
    read("search/RecentSearchList.tsx"),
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
  assert.match(read("songs/SongList.tsx"), /accessibilityRole="header"/);
});

test("Clear beside Recent searches and beside Your selection is in the secondary tone", () => {
  assert.match(
    read("search/RecentSearchList.tsx"),
    /label=\{strings\.playbackText\.clear\}\s+tone="secondary"/,
  );
  assert.match(read("dj/DjSelection.tsx"), /label=\{strings\.dj\.clear\}\s+tone="secondary"/);
});

test("a search result head is its 40dp lead-in (32dp under the lead song), its 16dp line and 8dp over its group", () => {
  const list = read("search/SearchResultsList.tsx");
  assert.match(list, /SECTION_HEAD - \(row\.underLead === true \? CELL \+ LEAD_INSET : 0\)/);
  assert.match(list, /case "heading":\s+return headingHeight\(row\);/);
  assert.doesNotMatch(list, /const HEADING =/, "no copy of the label head's height");
  assert.match(list, /height: headingHeight\(item\), paddingBottom: CELL \}/);
});

test("Settings' first group sits 24dp under the large title, later groups 40dp under the one above", () => {
  const page = read("app/settings/index.tsx");
  assert.match(page, /const FIRST_GROUP_GAP = CELL \* 3;/);
  assert.match(page, /const GROUP_GAP = CELL \* 5;/);
  assert.match(page, /paddingTop: index === 0 \? FIRST_GROUP_GAP : GROUP_GAP/);
});

// Review batch B (#1956): heads a sweep found still built by hand.

test("a release's New and Fixes are labels 8dp over their lines", () => {
  const page = read("app/settings/version-history.tsx");
  assert.match(
    page,
    /<View key=\{title\} style=\{\{ gap: CELL, paddingTop: CELL \}\}>\s*<CatalogLine header>\{title\}/,
  );
});

test("Diagnostics sits the page's 40dp under the releases, with no lead of its own", () => {
  assert.match(
    read("app/settings/version-history.tsx"),
    /<View>\s*<SettingsSectionHeading>\{text\.diagnosticsHead\}/,
  );
});

test("Save and See All beside the Looks heads are secondary, on the label's line", () => {
  const looks = read("settings/LooksSettingsSection.tsx");
  assert.match(looks, /label=\{strings\.looks\.save\}\s+tone="secondary"/);
  assert.match(looks, /label=\{strings\.looks\.seeAll\}\s+tone="secondary"/);
  assert.doesNotMatch(looks, /flex-row items-center justify-between">\s*<SettingsSectionHeading/);
  assert.match(looks, /className="mt-10 mb-2 flex-row items-end justify-between"/);
});

test("Failed downloads' actions are secondary and each reason's head is a label", () => {
  const failed = read("settings/FailedDownloadsSection.tsx");
  assert.match(failed, /label=\{strings\.settings\.retryAll\}\s+tone="secondary"/);
  assert.match(failed, /label=\{strings\.settings\.clearAll\}\s+tone="secondary"/);
  // Retry and Remove beside each reason share their props.
  assert.match(failed, /const GROUP_ACTION = \{\s*tone: "secondary",/);
  assert.equal(failed.match(/\{\.\.\.GROUP_ACTION\}/g)?.length, 2);
  assert.match(failed, /tone="secondary"\s+label=\{row\.expanded \?/);
  assert.match(failed, /<CatalogLine header className="flex-1">\s*\{row\.line\}/);
  assert.match(failed, /marginTop: first \? CELL \* 3 : SECTION_GAP/);
});

test("Genius's More insights is a label 40dp under the lyrics and 8dp over its rows", () => {
  const genius = read("nowPlaying/GeniusAnnotations.tsx");
  assert.match(
    genius,
    /paddingTop: CELL \* 5, gap: CELL \}\}>\s*<CatalogLine header>\{strings\.playbackText\.moreInsights\}/,
  );
});
