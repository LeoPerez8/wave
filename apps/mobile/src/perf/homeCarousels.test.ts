import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

/**
 * #1556: showing Home again cost the weak phone's UI thread about 430 ms, growing with Home's
 * size. Its cover carousels were horizontal ScrollViews that mounted every tile (staged across
 * frames, then all of them), and covers skipped Glide's memory cache, so each tile mounted or
 * recycled decoded its cover from disk again.
 */
const source = (path: string) => readFileSync(join(import.meta.dirname, "..", path), "utf8");

/** Home's rows of covers that scroll sideways, by file. */
const HOME_CAROUSELS = [
  "home/HomeSection.tsx",
  "home/HomeSections.tsx",
  "home/NewReleases.tsx",
  "home/UpcomingShows.tsx",
];

test("a recycled cover row is a horizontal Legend List that recycles its cells", () => {
  const row = source("catalog/CoverRow.tsx");
  const list = row.match(/<LegendList[\s\S]*?\/>/)?.[0] ?? "";
  assert.match(list, /\bhorizontal\b/);
  assert.match(list, /\brecycleItems\b/);
  // Cells reuse their component: an element keyed per item would remount in a recycled cell.
  assert.match(row, /createElement\(/);
});

test("Home's carousels mount only the tiles on screen and a little ahead (#1556)", () => {
  for (const file of HOME_CAROUSELS) {
    const page = source(file);
    assert.match(page, /<CoverRow[^>]*\brecycled\b/, `${file} draws its covers in a recycled row`);
    assert.doesNotMatch(page, /<CoverRow(?: staged)?>/, `${file} has a row that mounts every tile`);
    assert.doesNotMatch(page, /<ScrollView[^>]*\bhorizontal\b/, `${file} has its own sideways row`);
  }
});

test("Library history and Home artist mixes share the staged pager for six shortcuts at a time", () => {
  assert.match(source("home/RecentlyPlayedShelf.tsx"), /<ShortcutPages/);
  assert.match(source("home/HomeSection.tsx"), /<ShortcutPages/);
  const recent = source("home/ShortcutPages.tsx");
  assert.match(recent, /<MagicQueueCarousel\b[^>]*\bpages=\{pages\}/);
  assert.match(recent, /<MagicQueueCarousel\b[^>]*\bliquid=\{!recent && "mixes"\}/);
  assert.match(recent, /const PER_PAGE = 6/);
  assert.doesNotMatch(recent, /<ScrollView[^>]*\bhorizontal\b/);
});

test("a release tile registers nothing a recycled cell would lose (#1556)", () => {
  const releases = source("home/NewReleases.tsx");
  // Select All takes every release, mounted or not: the row reports them all, not each tile.
  const tile = releases.slice(
    releases.indexOf("function ReleaseTile"),
    releases.indexOf("function PlayReleases"),
  );
  assert.doesNotMatch(tile, /useHomeTiles\(/);
  // A tile's busy flag belongs to the release it was pressed on, not to the recycled cell.
  assert.doesNotMatch(tile, /useState\(false\)/);
});

test("covers stay decoded in memory between a recycle or a tab shown again (#1556)", () => {
  for (const file of ["catalog/Artwork.tsx", "catalog/TimedCover.tsx", "catalog/ArtistImage.tsx"]) {
    const image = source(file);
    for (const policy of image.match(/cachePolicy=(?:"[^"]*"|\{[^}]*\})/g) ?? [])
      assert.match(policy, /"memory-disk"/, `${file}: ${policy}`);
    assert.equal(
      (image.match(/<Image\b/g) ?? []).length,
      (image.match(/cachePolicy=/g) ?? []).length,
      `${file}: every image names its cache policy`,
    );
  }
});
