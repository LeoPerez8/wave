import assert from "node:assert/strict";
import test from "node:test";
import { homeItems, parseMobileHome, stagedMounts, type HomeItem } from "@wave/core";

import { CELL, grid as catalogGrid } from "../catalog/grid.ts";
import {
  SECTION_GAP,
  homeItemEstimate,
  homeSectionsViewport,
  homeSongGrid,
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
  items.slice(0, count).map((item) => (typeof item === "string" ? item : item.section));

test("Home's sections start under the status bar and the large title's 80 dp, a cell under it", () => {
  // 16 dp over the title, its 48 dp line (the ⋯'s target), 16 dp under it; the first
  // section then sits a cell down where its estimate counts a section's 40 dp gap.
  assert.equal(homeSectionsViewport(HEIGHT, STATUS_BAR), 800 - 24 - (16 + 48 + 16 + 8 - 40));
});

test("Home's first frame mounts the sections that start on screen: DJ, Magic Queue and Artist mixes", () => {
  const items = homeItems(parseMobileHome(null), { nothingPlayed: false });
  const [first, ...later] = firstFrame(items);
  // New releases and Upcoming shows often draw nothing, so they are counted as no height.
  // Captions now sit within covers, leaving room for the next shelf.
  assert.deepEqual(named(items, first!), [
    "new-releases",
    "upcoming-shows",
    "dj",
    "magic-queue",
    "artist-mixes",
  ]);
  assert.equal(later.at(-1), items.length);
});

test("with YT Music off DJ draws nothing, so In your orbit mounts in the first frame again", () => {
  const items = homeItems(parseMobileHome(null), { nothingPlayed: false });
  const [first] = firstFrame(items, 1, false);
  assert.ok(named(items, first!).includes("in-your-orbit"));
});

test("DJ's estimate is its gap above the card, and no height with YT Music off", () => {
  assert.equal(homeItemEstimate({ section: "dj" }, 1, WIDTH, true), SECTION_GAP + CELL * 21);
  assert.equal(homeItemEstimate({ section: "dj" }, 1, WIDTH, false), 0);
});

test("Magic Queue's estimate follows the 40dp lead-in, title line and gap over its grid", () => {
  const tiles = homeSongGrid(WIDTH - 2 * catalogGrid.margin, 1).height;
  assert.equal(
    homeItemEstimate({ section: "magic-queue" }, 1, WIDTH, true),
    40 + 26 + 12 + tiles + 48,
  );
});

test("Artist mixes reserve the same three shortcut rows as Library history", () => {
  for (const scale of [1, 1.5])
    assert.equal(
      homeItemEstimate({ section: "artist-mixes" }, scale, WIDTH, true),
      homeItemEstimate({ section: "recently-played" }, scale, WIDTH, true),
    );
});

test("without YouTube Music or personal playlists, shortcuts and Magic Queue take no room", () => {
  assert.equal(homeItemEstimate({ section: "magic-queue" }, 1, WIDTH, false), 0);
  assert.equal(homeItemEstimate({ section: "artist-mixes" }, 1, WIDTH, false), 0);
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

test("a Home shelf estimate follows the 40dp lead-in, 26dp title and 12dp group gap", () => {
  assert.equal(homeItemEstimate({ section: "recently-added" }, 1, WIDTH, true), 278);
});

test("at a large text size fewer sections fit, and each later frame mounts about a screen more", () => {
  const items = homeItems(parseMobileHome(null), { nothingPlayed: false });
  const plan = firstFrame(items, 2);
  assert.ok(plan[0]! <= 4);
  assert.ok(plan.length > 2);
  assert.equal(plan.at(-1), items.length);
});

test("offline playlist shortcuts reserve at most three rows, once under the active heading", () => {
  const estimate = (
    section: "artist-mixes" | "made-for-you",
    personal: number,
    shared: boolean,
    smart = 0,
  ) => homeItemEstimate({ section }, 1, WIDTH, false, { personal, shared, smart });
  const full = homeItemEstimate({ section: "recently-played" }, 1, WIDTH, false);
  assert.equal(estimate("artist-mixes", 8, true), full);
  assert.equal(estimate("artist-mixes", 1, true), 78 + catalogGrid.rowCover);
  assert.equal(estimate("made-for-you", 6, true), 0);
  assert.equal(estimate("made-for-you", 6, false), full);
  assert.ok(estimate("made-for-you", 6, false, 2) > estimate("made-for-you", 6, true, 2));
});

test("the two-source switch replaces the heading and reserves only the active grid and controls", () => {
  for (const scale of [1, 1.5]) {
    const estimate = (personal: number) =>
      homeItemEstimate({ section: "artist-mixes" }, scale, WIDTH, true, {
        shared: true,
        personal,
        smart: 0,
      });
    const rows = 3 * Math.max(catalogGrid.rowCover, 36 * scale) + 2 * CELL;
    assert.equal(estimate(0), 40 + 26 + 12 + rows);
    assert.equal(estimate(8), 40 + 48 + 8 + rows + 48);
  }
});
