import assert from "node:assert/strict";
import test from "node:test";

import { djPaletteColor, djSelectionVisual, recognizedCoverCanReveal } from "./discoveryMotion.ts";

test("the matched cover reveal waits for its image and stays still without artwork or motion", () => {
  const base = {
    matched: true,
    uri: "file://cover.jpg",
    readyUri: undefined,
    reducedMotion: false,
  };

  assert.equal(recognizedCoverCanReveal(base), false);
  assert.equal(recognizedCoverCanReveal({ ...base, readyUri: base.uri }), true);
  assert.equal(recognizedCoverCanReveal({ ...base, uri: undefined }), false);
  assert.equal(recognizedCoverCanReveal({ ...base, matched: false, readyUri: base.uri }), false);
  assert.equal(
    recognizedCoverCanReveal({ ...base, readyUri: base.uri, reducedMotion: true }),
    false,
  );
});

test("DJ uses available artist artwork colour and falls back to the current theme accent", () => {
  assert.equal(djPaletteColor({ dominant: "#123456", vibrant: "#abcdef" }, "#00aa88"), "#123456");
  assert.equal(djPaletteColor({ vibrant: "#abcdef" }, "#00aa88"), "#abcdef");
  assert.equal(djPaletteColor(null, "#00aa88"), "#00aa88");
});

test("DJ selection motion has unselected, selected, and continuous midpoint states", () => {
  const unselected = djSelectionVisual(0, 100, 6);
  assert.equal(unselected.pictureScale, 100 / 88);
  assert.equal(unselected.ringOpacity, 0);
  assert.equal(unselected.checkOpacity, 0);

  const selected = djSelectionVisual(1, 100, 6);
  assert.equal(selected.pictureScale, 1);
  assert.equal(selected.ringOpacity, 1);
  assert.equal(selected.checkScale, 1);

  const halfway = djSelectionVisual(0.5, 100, 6);
  assert.ok(halfway.pictureScale > selected.pictureScale);
  assert.ok(halfway.pictureScale < unselected.pictureScale);
  assert.equal(halfway.ringOpacity, 0.5);
});
