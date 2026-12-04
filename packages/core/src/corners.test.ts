import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { concentricRadius, fullRadius, largeCoverRadius } from "./index.ts";

describe("concentricRadius", () => {
  test("an inner corner inset evenly is the outer radius minus the inset", () => {
    // A 20-radius card holding a 64 dp square 6 dp in from its edges.
    assert.equal(concentricRadius({ outerRadius: 20, insetX: 6, insetY: 6, size: 64 }), 14);
  });

  test("with uneven insets the corner follows the farther edge, so it never crowds the curve", () => {
    // The mini player: a 56 dp pill (radius 28), 40 dp artwork 12 dp in from the side.
    assert.equal(concentricRadius({ outerRadius: 28, insetX: 12, insetY: 8, size: 40 }), 16);
    assert.equal(concentricRadius({ outerRadius: 28, insetX: 8, insetY: 12, size: 40 }), 16);
  });

  test("a square inset deeper than the outer radius keeps square corners", () => {
    assert.equal(concentricRadius({ outerRadius: 10, insetX: 16, insetY: 16, size: 40 }), 0);
  });

  test("a small square in a very round shape rounds no further than a circle", () => {
    assert.equal(concentricRadius({ outerRadius: 40, insetX: 4, insetY: 4, size: 24 }), 12);
  });
});

describe("largeCoverRadius", () => {
  test("a cover the reference tile's size takes the tile's 6 dp corner", () => {
    assert.equal(largeCoverRadius(136), 6);
  });

  test("a larger cover rounds in proportion, so its corner reads like the tile's", () => {
    // Twice the reference tile, twice the corner; Now Playing's 340 dp cover gets 15 dp.
    assert.equal(largeCoverRadius(272), 12);
    assert.equal(largeCoverRadius(340), 15);
  });

  test("a cover smaller than the reference tile never drops below the tile's corner", () => {
    assert.equal(largeCoverRadius(80), 6);
    assert.equal(largeCoverRadius(0), 6);
  });
});

describe("fullRadius", () => {
  test("rounds a square into a circle", () => {
    assert.equal(fullRadius(40), 20);
  });

  test("rounds a box into a pill by its smaller side", () => {
    assert.equal(fullRadius(240, 56), 28);
    assert.equal(fullRadius(48, 64), 24);
  });
});
