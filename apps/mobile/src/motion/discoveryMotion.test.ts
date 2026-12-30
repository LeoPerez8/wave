import assert from "node:assert/strict";
import test from "node:test";

import {
  djPaletteColor,
  djSelectionVisual,
  recognizedCoverCanReveal,
  recognizedCoverClipRect,
} from "./discoveryMotion.ts";

test("the matched cover reveal waits for decoded artwork and stays still without artwork or motion", () => {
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

test("the cover's clip grows each waveform bar into the full-height image", () => {
  const first = recognizedCoverClipRect(0, 330, 0);
  assert.equal(first.x, 0);
  assert.equal(first.width, 10);
  assert.ok(Math.abs(first.height - 6.2) < 1e-9);
  assert.equal(first.y, (330 - first.height) / 2);

  const middle = recognizedCoverClipRect(0.5, 330, 16);
  assert.equal(middle.x, 160);
  assert.equal(middle.width, 10);
  assert.ok(middle.height > 15 && middle.height < 330);
  assert.equal(middle.y, (330 - middle.height) / 2);

  assert.deepEqual(recognizedCoverClipRect(1, 330, 32), {
    x: 320,
    y: 0,
    width: 10,
    height: 330,
  });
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
