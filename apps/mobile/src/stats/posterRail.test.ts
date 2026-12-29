import assert from "node:assert/strict";
import { test } from "node:test";
import { posterRail, posterPages, sharedPageIndex } from "./posterRail.ts";

test("album keeps its title and export when no artist remains, and summary is always available", () => {
  assert.deepEqual(posterPages(["minutes", "topAlbum", "summary"]), [0, 5]);
  assert.deepEqual(posterPages(["topArtists", "summary"]), [0, 1]);
  assert.deepEqual(posterPages(["summary"]), [0]);
  assert.equal(posterRail(390, 640, 2).indexAt(900), 1);
});

test("Recap keeps the whole export in view and centres both ends of the rail", () => {
  for (const [width, height] of [
    [390, 640],
    [360, 440],
    [800, 240],
  ] as const) {
    const rail = posterRail(width, height, 3);
    assert.ok((rail.width * 16) / 9 <= height);
    assert.ok(rail.width < width);
    assert.equal(rail.inset * 2 + rail.width, width);
    assert.equal(rail.indexAt(rail.interval), 1);
    assert.equal(rail.indexAt(rail.interval * 2), 2);
  }
});
test("a partial swipe keeps the closest poster, including overscroll", () => {
  const rail = posterRail(400, 640, 3);
  assert.equal(rail.indexAt(-500), 0);
  assert.equal(rail.indexAt(rail.interval * 0.49), 0);
  assert.equal(rail.indexAt(rail.interval * 0.51), 1);
  assert.equal(rail.indexAt(2000), 2);
});

test("returning from Share restores the shared poster even if a swipe settled elsewhere", () => {
  const sparse = posterPages(["topAlbum", "summary"]);
  const rail = posterRail(390, 640, sparse.length);
  const poster = sparse[1]!;
  const restored = sharedPageIndex(sparse, poster);
  assert.equal(restored, 1);
  assert.equal(sparse[rail.indexAt(restored * rail.interval)], poster);
  assert.equal(sharedPageIndex([0, 1, 2, 3, 4, 5], poster), 5);
  assert.equal(sharedPageIndex([0], poster), 0);
});

test("all-time age can arrive after the listener reached the album without changing their poster", () => {
  const kinds = ["topSongs", "topArtists", "topAlbum", "habits", "summary"];
  const before = posterPages(kinds);
  assert.deepEqual(before, [0, 1, 2, 3, 5]);
  const after = posterPages(kinds, true);
  assert.deepEqual(after, [0, 1, 2, 3, 4, 5]);
  assert.equal(sharedPageIndex(after, before[4]!), 5);
});

test("only one poster shows, even in landscape, and its liquid layer stays inset", () => {
  for (const [width, height] of [
    [360, 800],
    [800, 360],
  ] as const) {
    const rail = posterRail(width, height, 6);
    assert.equal(rail.interval, width);
    assert.ok(rail.width < width);
    assert.ok(height > rail.width * 1.5);
    assert.equal(rail.width, width === 360 ? 358 : 202);
    assert.equal(rail.indexAt(width * 5), 5);
  }
});
