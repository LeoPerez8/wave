import assert from "node:assert/strict";
import test from "node:test";

import { artworkTransform, rememberArtworkOpening, takeArtworkOpening } from "./measuredArtwork.ts";

const source = { left: 20, top: 80, right: 100, bottom: 160 };
const destination = { left: 40, top: 24, right: 340, bottom: 324 };

test("a matching recent artwork opening maps the destination cover to the measured source", () => {
  rememberArtworkOpening({ key: "album:7", uri: "file:///cover", frame: source, capturedAt: 500 });
  assert.deepEqual(takeArtworkOpening("album:7", "file:///cover", 900), {
    key: "album:7",
    uri: "file:///cover",
    frame: source,
    capturedAt: 500,
  });
  assert.deepEqual(artworkTransform(source, destination), {
    translateX: -20,
    translateY: 56,
    scaleX: 80 / 300,
    scaleY: 80 / 300,
  });
});

test("a source is single-use and stale, mismatched or invalid geometry is ineligible", () => {
  rememberArtworkOpening({ key: "album:7", uri: "cover", frame: source, capturedAt: 100 });
  assert.equal(takeArtworkOpening("album:8", "cover", 101), undefined);
  assert.equal(takeArtworkOpening("album:7", "cover", 101), undefined);
  rememberArtworkOpening({ key: "album:7", uri: "cover", frame: source, capturedAt: 100 });
  assert.equal(takeArtworkOpening("album:7", "other", 101), undefined);
  rememberArtworkOpening({
    key: "album:7",
    uri: "cover",
    frame: { left: 4, top: 4, right: 4, bottom: 20 },
    capturedAt: 100,
  });
  assert.equal(takeArtworkOpening("album:7", "cover", 101), undefined);
  rememberArtworkOpening({ key: "album:7", uri: "cover", frame: source, capturedAt: 100 });
  assert.equal(takeArtworkOpening("album:7", "cover", 1301), undefined);
});
