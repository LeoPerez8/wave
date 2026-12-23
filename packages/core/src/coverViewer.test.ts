import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  adjustFraming,
  COVER_AT_REST,
  COVER_SHAPE,
  coverDropCloses,
  dragCover,
  framingView,
  pinchCover,
} from "./index.ts";

// An album's cover seen large (docs/spec.md, story 15a), on a phone 400 dp wide.
const SIDE = 400;

describe("the cover at rest", () => {
  test("fills the width", () => {
    assert.deepEqual(framingView(COVER_SHAPE, SIDE, COVER_AT_REST.framing), {
      scale: 400,
      translateX: 0,
      translateY: 0,
    });
  });

  test("follows a finger down, and not up or sideways", () => {
    const down = dragCover(SIDE, dragCover(SIDE, COVER_AT_REST, 30, 50), 0, 10);
    assert.equal(down.drop, 60);
    assert.deepEqual(down.framing, COVER_AT_REST.framing);
    assert.equal(dragCover(SIDE, down, 0, -90).drop, 0);
  });

  test("closes when let go far down, or flung down", () => {
    assert.equal(coverDropCloses(SIDE, { ...COVER_AT_REST, drop: 180 }, 0), true);
    assert.equal(coverDropCloses(SIDE, { ...COVER_AT_REST, drop: 40 }, 2000), true);
  });

  test("stays when let go near where it was, or flung back up", () => {
    assert.equal(coverDropCloses(SIDE, { ...COVER_AT_REST, drop: 40 }, 0), false);
    assert.equal(coverDropCloses(SIDE, { ...COVER_AT_REST, drop: 180 }, -2000), false);
    assert.equal(coverDropCloses(SIDE, COVER_AT_REST, 2000), false);
  });
});

describe("the cover zoomed in", () => {
  // Twice as large around its centre: 200 dp hang out on each side.
  const zoomed = pinchCover(SIDE, COVER_AT_REST, 2, 200, 200);

  test("a pinch grows it around the fingers", () => {
    assert.deepEqual(framingView(COVER_SHAPE, SIDE, zoomed.framing), {
      scale: 800,
      translateX: -200,
      translateY: -200,
    });
  });

  test("a drag moves it, up to its edges, and never closes it", () => {
    const lifted = { ...zoomed, pinched: false };
    const moved = dragCover(SIDE, lifted, 50, 1000);
    const view = framingView(COVER_SHAPE, SIDE, moved.framing);
    assert.equal(Math.round(view.translateX), -150);
    assert.equal(Math.round(view.translateY), 0);
    assert.equal(moved.drop, 0);
    assert.equal(coverDropCloses(SIDE, moved, 5000), false);
  });

  test("pinched back to the width, the same touch doesn't close it", () => {
    const back = pinchCover(SIDE, zoomed, 0.1, 200, 200);
    assert.equal(back.framing.zoom, 1);
    const dragged = dragCover(SIDE, back, 0, 300);
    assert.equal(dragged.drop, 0);
    assert.equal(coverDropCloses(SIDE, dragged, 3000), false);
  });

  test("a pinch that starts as the cover is dragged down takes it back", () => {
    const pinched = pinchCover(SIDE, dragCover(SIDE, COVER_AT_REST, 0, 20), 1.5, 200, 200);
    assert.equal(pinched.drop, 0);
    assert.equal(pinched.framing.zoom, 1.5);
  });

  test("a screen reader's zoom reaches the same places", () => {
    assert.equal(adjustFraming(COVER_SHAPE, COVER_AT_REST.framing, "zoomIn").zoom, 1.25);
  });
});
