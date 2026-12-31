import assert from "node:assert/strict";
import test from "node:test";

import {
  artworkReturnTarget,
  artworkFrameIsVisible,
  artworkTransform,
  clearArtworkReturnTarget,
  openingPicture,
  rememberArtworkOpening,
  returnPendingArtworkToSource,
  settleArtworkReturn,
  takeArtworkOpening,
} from "./measuredArtwork.ts";

const source = { left: 20, top: 80, right: 100, bottom: 160 };
const destination = { left: 40, top: 24, right: 340, bottom: 324 };

test("a matching recent artwork opening maps the destination cover to the measured source", () => {
  rememberArtworkOpening({ key: "album:7", uri: "file:///cover", frame: source, capturedAt: 500 });
  assert.deepEqual(takeArtworkOpening("album:7", "file:///cover", destination, 900), {
    key: "album:7",
    uri: "file:///cover",
    frame: source,
    capturedAt: 500,
  });
  assert.deepEqual(artworkTransform(source, destination), {
    translateX: -130,
    translateY: -54,
    scaleX: 80 / 300,
    scaleY: 80 / 300,
  });
});

test("a destination without geometry does not consume the opening source", () => {
  rememberArtworkOpening({ key: "album:9", uri: "cover", frame: source, capturedAt: 200 });
  assert.equal(takeArtworkOpening("album:9", "cover", undefined, 201), undefined);
  assert.equal(
    takeArtworkOpening("album:9", "cover", { left: 2, top: 2, right: 2, bottom: 20 }, 201),
    undefined,
  );
  assert.equal(takeArtworkOpening("album:9", "cover", destination, 202)?.key, "album:9");
});

test("a return target stays available for the stacked page and rejects a recycled cell", () => {
  let current = true;
  const node = { measureInWindow: () => undefined };
  rememberArtworkOpening({
    key: "album:10",
    uri: "cover",
    frame: source,
    capturedAt: 10,
    node,
    isCurrent: () => current,
  });
  assert.equal(takeArtworkOpening("album:10", "cover", destination, 11)?.key, "album:10");
  assert.equal(artworkReturnTarget("album:10", "cover")?.key, "album:10");
  current = false;
  assert.equal(artworkReturnTarget("album:10", "cover"), undefined);
  clearArtworkReturnTarget("album:10");
  assert.equal(artworkReturnTarget("album:10", "cover"), undefined);
});

test("artwork scales around the view center when source and destination have different sizes", () => {
  const small = { left: 12, top: 30, right: 72, bottom: 90 };
  const large = { left: 100, top: 120, right: 300, bottom: 320 };
  assert.deepEqual(artworkTransform(small, large), {
    translateX: -158,
    translateY: -160,
    scaleX: 0.3,
    scaleY: 0.3,
  });
});

test("a return animation requires the complete source cell to remain on screen", () => {
  assert.equal(artworkFrameIsVisible(source, 400, 800), true);
  assert.equal(artworkFrameIsVisible({ ...source, left: -1 }, 400, 800), false);
  assert.equal(artworkFrameIsVisible({ ...source, bottom: 801 }, 400, 800), false);
  assert.equal(artworkFrameIsVisible(undefined, 400, 800), false);
});

test("a source is single-use and stale, mismatched or invalid geometry is ineligible", () => {
  rememberArtworkOpening({ key: "album:7", uri: "cover", frame: source, capturedAt: 100 });
  assert.equal(takeArtworkOpening("album:8", "cover", destination, 101), undefined);
  assert.equal(takeArtworkOpening("album:7", "cover", undefined, 101), undefined);
  assert.equal(takeArtworkOpening("album:7", "cover", destination, 101)?.key, "album:7");
  rememberArtworkOpening({ key: "album:7", uri: "cover", frame: source, capturedAt: 100 });
  assert.equal(takeArtworkOpening("album:7", "other", destination, 101), undefined);
  rememberArtworkOpening({
    key: "album:7",
    uri: "cover",
    frame: { left: 4, top: 4, right: 4, bottom: 20 },
    capturedAt: 100,
  });
  assert.equal(takeArtworkOpening("album:7", "cover", destination, 101), undefined);
  rememberArtworkOpening({ key: "album:7", uri: "cover", frame: source, capturedAt: 100 });
  assert.equal(takeArtworkOpening("album:7", "cover", destination, 1301), undefined);
});

test("grid to album to back returns once using the settled detail frame", () => {
  const calls: unknown[] = [];
  rememberArtworkOpening({
    key: "album:back",
    uri: "cover",
    frame: source,
    capturedAt: 1,
    node: { measureInWindow: () => undefined },
    returnTo: (frame) => {
      calls.push(frame);
      return true;
    },
  });
  const settled = { left: 42, top: 30, right: 342, bottom: 330 };
  settleArtworkReturn("album:back", settled);
  assert.equal(returnPendingArtworkToSource(), true);
  assert.deepEqual(calls, [settled]);
  assert.equal(returnPendingArtworkToSource(), false);
});

test("returning from a deeper page to the album does not consume the grid return", () => {
  const calls: unknown[] = [];
  rememberArtworkOpening({
    key: "album:deeper",
    uri: "cover",
    frame: source,
    capturedAt: 1,
    node: { measureInWindow: () => undefined },
    returnTo: (frame) => {
      calls.push(frame);
      return true;
    },
  });
  // The album's focus may resume, but only the source grid invokes this transition.
  assert.deepEqual(calls, []);
  assert.equal(artworkReturnTarget("album:deeper", "cover")?.key, "album:deeper");
  assert.equal(returnPendingArtworkToSource(), true);
  assert.equal(calls.length, 1);
});

test("a page opened from a card has the picture the card drew, when it is large enough for it", () => {
  const hash = "a".repeat(40);
  const medium = `content://dev.leoperez.wave.artwork/medium/${hash}`;
  const cover = `content://dev.leoperez.wave.artwork/${hash}`;
  const drawn = { image: medium, size: 160 };
  const press = (over: object = {}) =>
    rememberArtworkOpening({
      key: "album:5",
      uri: medium,
      frame: source,
      capturedAt: 100,
      drawn,
      ...over,
    });
  press();
  assert.equal(openingPicture("album:5", cover, 145, 300), drawn);
  assert.equal(openingPicture("album:5", cover, 161, 300), undefined, "a small card's would blur");
  assert.equal(openingPicture("album:6", cover, 145, 300), undefined, "another album");
  assert.equal(openingPicture("album:5", "file:///other", 145, 300), undefined, "another cover");
  assert.equal(openingPicture("album:5", cover, 145, 1301), undefined, "an older press");
  press({ drawn: undefined });
  assert.equal(openingPicture("album:5", cover, 145, 300), undefined);
  clearArtworkReturnTarget("album:5");
});
