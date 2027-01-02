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

const firstFrame = (items: readonly HomeItem[], fontScale = 1, ytMusic = true, tickets = 0) =>
  stagedMounts({
    estimates: items.map((item) => homeItemEstimate(item, fontScale, WIDTH, ytMusic, 0, tickets)),
    viewport: homeSectionsViewport(HEIGHT, STATUS_BAR),
  });

const named = (items: readonly HomeItem[], count: number) =>
  items.slice(0, count).map((item) => (typeof item === "string" ? item : item.section));

test("Home's sections start under the status bar and the large title's 64 dp, a cell under it", () => {
  // The title starts 16 dp below the safe inset, centred on the gear.
  assert.equal(homeSectionsViewport(HEIGHT, STATUS_BAR), 800 - 24 - (16 + 32 + 16 + 8 - 40));
});

test("Home's first frame mounts the sections that start on screen: DJ, Magic Queue and Artist mixes", () => {
  const items = homeItems(parseMobileHome(null), { nothingPlayed: false });
  const [first, ...later] = firstFrame(items);
  // Upcoming shows can draw nothing, so it counts as no height.
  // Captions now sit within covers, leaving room for the next shelf.
  assert.deepEqual(named(items, first!), ["upcoming-shows", "dj", "magic-queue", "artist-mixes"]);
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
  assert.equal(homeItemEstimate({ section: "magic-queue" }, 1, WIDTH, true), 40 + 26 + 12 + tiles);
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
  const estimate = (personal: number) =>
    homeItemEstimate({ section: "artist-mixes" }, 1, WIDTH, false, personal);
  const full = homeItemEstimate({ section: "recently-played" }, 1, WIDTH, false);
  assert.equal(estimate(8), full);
  assert.equal(estimate(1), 78 + catalogGrid.rowCover);
});

test("the two-source heading includes the switch, whose row holds the page dots", () => {
  for (const scale of [1, 1.5]) {
    const estimate = (personal: number) =>
      homeItemEstimate({ section: "artist-mixes" }, scale, WIDTH, true, personal);
    const rows = 3 * Math.max(catalogGrid.rowCover, 36 * scale) + 2 * CELL;
    assert.equal(estimate(0), 40 + 26 + 12 + rows);
    assert.equal(estimate(2), 40 + 26 + 12 + 32 + 12 + rows);
    assert.equal(estimate(8), estimate(2));
  }
});

test("kept tickets take their height, so the first frame leaves out the section they push off screen", () => {
  const items = homeItems(parseMobileHome(null), { nothingPlayed: false });
  const mounted = (tickets: number) => named(items, firstFrame(items, 1, true, tickets)[0]!);
  assert.deepEqual(mounted(0), ["upcoming-shows", "dj", "magic-queue", "artist-mixes"]);
  for (const tickets of [1, 4])
    assert.deepEqual(mounted(tickets), ["upcoming-shows", "dj", "magic-queue"]);
});

test("the tickets' estimate is their heading, the pile's room and a ticket with one line of names", () => {
  const estimate = (tickets: number, scale = 1) =>
    homeItemEstimate({ section: "upcoming-shows" }, scale, WIDTH, true, 0, tickets);
  const card = WIDTH - 2 * catalogGrid.margin;
  // Its border, the portrait under 7 dp, then the name and the date with 6 dp around them.
  const ticket = 2 + 7 + (((card * 250) / 460) * 0.78 - 8) + 6 + 22 + 1 + 16 + 6;
  assert.equal(estimate(0), 0);
  assert.ok(Math.abs(estimate(1) - (40 + 26 + 12 + ticket)) < 0.001);
  // Behind the top one, a pile shows 44 dp above it and 15 under.
  assert.ok(Math.abs(estimate(2) - estimate(1) - 59) < 0.001);
  assert.equal(estimate(9), estimate(2));
  assert.equal(estimate(2, 2), estimate(2), "large text only errs short");
});
