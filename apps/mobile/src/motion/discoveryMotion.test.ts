import assert from "node:assert/strict";
import test from "node:test";

import { djSelectionVisual, recognizedCoverBands } from "./discoveryMotion.ts";

test("a recognized cover is partitioned into six contiguous strips that fill the cover", () => {
  const bands = recognizedCoverBands(186);

  assert.equal(bands.length, 6);
  assert.equal(bands[0]?.top, 0);
  for (const [index, band] of bands.entries()) {
    assert.ok(band.height > 0);
    assert.equal(band.top + band.height, bands[index + 1]?.top ?? 186);
  }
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
