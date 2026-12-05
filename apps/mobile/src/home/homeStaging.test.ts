import assert from "node:assert/strict";
import test from "node:test";
import { homeItems, parseHomeArrangement, stagedMounts, type HomeItem } from "@wave/core";

import { CELL, grid as catalogGrid } from "../catalog/grid.ts";
import {
  SECTION_GAP,
  homeItemEstimate,
  homeSectionsViewport,
  magicQueueGrid,
} from "./homeOpening.ts";

/** A small phone: 411 dp wide, 800 dp tall under a 24 dp status bar, at the default text size. */
const WIDTH = 411;
const HEIGHT = 800;
const STATUS_BAR = 24;

const firstFrame = (items: readonly HomeItem[], fontScale = 1, ytMusic = true) =>
  stagedMounts({
    estimates: items.map((item) => homeItemEstimate(item, fontScale, WIDTH, ytMusic)),
    viewport: homeSectionsViewport(HEIGHT, STATUS_BAR),
  });

const named = (items: readonly HomeItem[], count: number) =>
  items
    .slice(0, count)
    .map((item) =>
      typeof item === "string" ? item : "section" in item ? item.section : item.index.join("+"),
    );

test("Home's sections start under the status bar and the large title's 80 dp, a cell under it", () => {
  // 16 dp over the title, its 48 dp line (the ⋯'s target), 16 dp under it; the first
  // section then sits a cell down where its estimate counts a section's 40 dp gap.
  assert.equal(homeSectionsViewport(HEIGHT, STATUS_BAR), 800 - 24 - (16 + 48 + 16 + 8 - 40));
});

test("Home's first frame mounts the sections that start on screen: DJ and Discover", () => {
  const items = homeItems(parseHomeArrangement(null), { nothingPlayed: false });
  const [first, ...later] = firstFrame(items);
  // New releases and Upcoming shows often draw nothing, so they are counted as no height.
  // Under Home's title, DJ's card and Discover's grid fill a small phone, so In your orbit
  // follows a frame later.
  assert.deepEqual(named(items, first!), ["new-releases", "upcoming-shows", "dj", "discover"]);
  assert.equal(later.at(-1), items.length);
});

test("with YT Music off DJ draws nothing, so In your orbit's row mounts in the first frame again", () => {
  const items = homeItems(parseHomeArrangement(null), { nothingPlayed: false });
  const [first] = firstFrame(items, 1, false);
  // In your orbit is the first row of an index since #1699.
  assert.ok(named(items, first!).some((name) => name.split("+").includes("in-your-orbit")));
});

test("DJ's estimate is its gap above the card, and no height with YT Music off", () => {
  assert.equal(homeItemEstimate({ section: "dj" }, 1, WIDTH, true), SECTION_GAP + CELL * 21);
  assert.equal(homeItemEstimate({ section: "dj" }, 1, WIDTH, false), 0);
});

test("Discover's estimate follows the 40dp lead-in, 16dp row head and 12dp gap over the Magic Queue's grid", () => {
  // No "Discover" heading since #1696; its first row's head keeps the browsing rhythm (#1742).
  const tiles = magicQueueGrid(WIDTH - 2 * catalogGrid.margin, 1).height;
  assert.equal(homeItemEstimate({ section: "discover" }, 1, WIDTH, true), 40 + 16 + 12 + tiles);
});

test("sections that may draw nothing count no height, so the first frame never ends short", () => {
  for (const id of ["new-releases", "upcoming-shows", "community-playlists"] as const)
    assert.equal(homeItemEstimate({ section: id }, 1, WIDTH, true), 0);
  assert.equal(homeItemEstimate("play-hint", 1, WIDTH, true), 0);
});

test("a section's estimate is no taller than its heading over its content's room", () => {
  // Erring short: the heading's margin, line and gap, then what HomeSectionSpace keeps.
  const orbit = homeItemEstimate({ section: "in-your-orbit" }, 1, WIDTH, true);
  assert.ok(orbit > 300 && orbit < 700, `In your orbit's estimate ${orbit}`);
  const shelf = homeItemEstimate({ section: "recently-added" }, 1, WIDTH, true);
  assert.ok(shelf > 200 && shelf < 400, `a shelf's estimate ${shelf}`);
});

test("a Home shelf estimate follows the 40dp lead-in, 16dp head and 12dp group gap", () => {
  assert.equal(homeItemEstimate({ section: "recently-added" }, 1, WIDTH, true), 268);
});

test("an index counts only the row that always shows, Stats', under the section gap", () => {
  const index = { index: ["most-played-albums", "favorites", "stats"] } as const;
  assert.equal(homeItemEstimate(index, 1, WIDTH, true), SECTION_GAP + catalogGrid.row);
  // Its other rows go when nothing is played or starred, so they count nothing.
  assert.equal(homeItemEstimate({ index: ["favorites"] }, 1, WIDTH, true), 0);
});

test("at a large text size fewer sections fit, and each later frame mounts about a screen more", () => {
  const items = homeItems(parseHomeArrangement(null), { nothingPlayed: false });
  const plan = firstFrame(items, 2);
  assert.ok(plan[0]! <= 4);
  // The rest takes later frames. Since #1699 Home is short: its index rows fit in one more.
  assert.ok(plan.length > 1);
  assert.equal(plan.at(-1), items.length);
});
