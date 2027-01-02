import assert from "node:assert/strict";
import { test } from "node:test";

import { coldQueueSwipeLine, flightHomeLine, flightOpeningLine, flightPage } from "./index.ts";

test("a flight's page is its kind, and never anything of its subject", () => {
  assert.deepEqual(
    ["artist:12", "playlist:5", "album:9", "playingAlbum", "recap:2026", "Some Name:1", ""].map(
      flightPage,
    ),
    ["artist", "playlist", "album", "album", "recap", "other", "other"],
  );
});

test("an opening says how it left and when each step came, from the tap", () => {
  assert.equal(
    flightOpeningLine({
      page: "artist",
      landedMs: 120.4,
      loadedMs: 150,
      heardMs: 170,
      left: "allDrawn",
      leftMs: 171,
      movedMs: 180,
    }),
    "Flight to artist page: left all drawn 171 ms after the tap, landed 120 ms, last image loaded 150 ms, heard 170 ms, moving 180 ms",
  );
});

test("an opening leaves out the steps that never came", () => {
  assert.equal(
    flightOpeningLine({ page: "playlist", left: "gaveUp", leftMs: 1500 }),
    "Flight to playlist page: gave up 1500 ms after the tap",
  );
  assert.match(
    flightOpeningLine({ page: "recap", left: "late", leftMs: 300, landedMs: 190 }),
    /^Flight to recap page: left late 300 ms after the tap, landed 190 ms$/,
  );
});

test("a flight home shows the trip from the UI thread to JS and back", () => {
  assert.equal(
    flightHomeLine({
      page: "playlist",
      covers: true,
      coveredMs: 95,
      releasedMs: 111,
      movedMs: 128,
    }),
    "Flight home from playlist page: covered 95 ms after it left, released 111 ms, moving 128 ms",
  );
  assert.equal(
    flightHomeLine({ page: "album", covers: false, coveredMs: 12, releasedMs: 20 }),
    "Flight home from album page: already covered 12 ms after it left, released 20 ms",
  );
});

test("a cold Queue swipe says how it ended", () => {
  assert.equal(
    coldQueueSwipeLine({ swipedMs: 180, heardMs: 42, outcome: "opened" }),
    "Cold Queue swipe: opened, lifted after 180 ms, heard 42 ms later",
  );
});
