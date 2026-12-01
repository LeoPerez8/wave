import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { pressAfterUiTap, settleSheet, sheetTap } from "./index.ts";

// Now Playing as tall as the S24+ window, in dp.
const height = 900;

describe("settleSheet", () => {
  test("dragging Now Playing down a quarter of the screen and letting go dismisses it", () => {
    assert.equal(settleSheet({ from: "open", offset: 240, velocity: 50, height }), "closed");
  });

  test("a short, slow drag down springs back open", () => {
    assert.equal(settleSheet({ from: "open", offset: 150, velocity: 50, height }), "open");
  });

  test("a quick flick down dismisses even when it is short", () => {
    assert.equal(settleSheet({ from: "open", offset: 60, velocity: 1200, height }), "closed");
  });

  test("flicking back up after dragging down keeps it open, even past the distance", () => {
    assert.equal(settleSheet({ from: "open", offset: 400, velocity: -1200, height }), "open");
  });

  test("a tremor with speed but almost no travel doesn't dismiss", () => {
    assert.equal(settleSheet({ from: "open", offset: 6, velocity: 1200, height }), "open");
  });

  test("swiping the mini player a quarter of the way up opens Now Playing", () => {
    assert.equal(settleSheet({ from: "closed", offset: 660, velocity: -50, height }), "open");
  });

  test("a short, slow swipe up from the mini player falls back closed", () => {
    assert.equal(settleSheet({ from: "closed", offset: 800, velocity: -50, height }), "closed");
  });

  test("a quick flick up from the mini player opens it", () => {
    assert.equal(settleSheet({ from: "closed", offset: 840, velocity: -1200, height }), "open");
  });

  test("pulling back down while opening closes it again", () => {
    assert.equal(settleSheet({ from: "closed", offset: 300, velocity: 1200, height }), "closed");
  });
});

describe("sheetTap", () => {
  // The mini player's long-press delay and its drag slop, as the app passes them.
  const rule = { longPressMs: 250, slop: 12 };

  test("a finger lifted quickly where it went down is a tap", () => {
    assert.equal(sheetTap({ ...rule, heldMs: 60, dx: 2, dy: -3 }), true);
  });

  test("a finger held to the long press is the long press's, not a tap", () => {
    assert.equal(sheetTap({ ...rule, heldMs: 250, dx: 0, dy: 0 }), false);
    assert.equal(sheetTap({ ...rule, heldMs: 249, dx: 0, dy: 0 }), true);
  });

  test("a finger that travelled past the slop is a drag, not a tap", () => {
    assert.equal(sheetTap({ ...rule, heldMs: 60, dx: 12, dy: 0 }), false);
    assert.equal(sheetTap({ ...rule, heldMs: 60, dx: 0, dy: -12 }), false);
    assert.equal(sheetTap({ ...rule, heldMs: 60, dx: 8, dy: 8 }), true);
  });

  test("a lift stamped before its touch (a clock step) still counts as quick", () => {
    assert.equal(sheetTap({ ...rule, heldMs: -5, dx: 0, dy: 0 }), true);
  });
});

describe("pressAfterUiTap", () => {
  // The press under a UI-thread tap hears its lift on JS, stamped on the same clock as the tap.
  test("the press of the touch the UI thread tapped does nothing more", () => {
    assert.deepEqual(pressAfterUiTap({ taps: 1, taken: 0, tappedAt: 1003, liftedAt: 1000 }), {
      follows: true,
      taken: 1,
    });
  });

  test("a press with no new UI tap runs", () => {
    assert.deepEqual(pressAfterUiTap({ taps: 1, taken: 1, tappedAt: 1003, liftedAt: 2000 }), {
      follows: false,
      taken: 1,
    });
  });

  test("two quick taps the UI thread took both before JS heard either: both presses do nothing", () => {
    const first = pressAfterUiTap({ taps: 2, taken: 0, tappedAt: 1203, liftedAt: 1000 });
    assert.deepEqual(first, { follows: true, taken: 1 });
    const second = pressAfterUiTap({ taps: 2, taken: first.taken, tappedAt: 1203, liftedAt: 1200 });
    assert.deepEqual(second, { follows: true, taken: 2 });
  });

  test("a UI tap whose press never ran doesn't swallow a later touch's press", () => {
    assert.deepEqual(pressAfterUiTap({ taps: 1, taken: 0, tappedAt: 1003, liftedAt: 5000 }), {
      follows: false,
      taken: 1,
    });
  });

  test("a screen reader's activation, with no touch, always runs and leaves the taps pending", () => {
    for (const liftedAt of [Number.NaN, Number.POSITIVE_INFINITY])
      assert.deepEqual(pressAfterUiTap({ taps: 1, taken: 0, tappedAt: 1003, liftedAt }), {
        follows: false,
        taken: 0,
      });
  });
});
