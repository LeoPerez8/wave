/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { measurePressed, type Measurable } from "./measureRect.ts";

/** A laid-out view at [x], [y], [width] by [height] in the window. */
const viewAt = (x: number, y: number, width: number, height: number): Measurable => ({
  measureInWindow: (callback) => callback(x, y, width, height),
});

describe("measurePressed", () => {
  test("a press highlights itself where it rests, with the row's corners", async () => {
    // The sink is the native box's own (#1610): the layout a measure reads is the resting one.
    const segment = viewAt(100, 80, 200, 40);
    assert.deepEqual(await measurePressed(segment), {
      rect: { left: 100, top: 80, right: 300, bottom: 120 },
      radius: undefined,
    });
  });

  test("a press with a highlight view highlights that view, with its radius", async () => {
    const segment = viewAt(110, 82, 80, 36);
    // The toggle's drawn pill: 160 by 32, which doesn't sink with the segment.
    const pill = viewAt(100, 90, 160, 32);
    assert.deepEqual(
      await measurePressed(segment, { highlight: { view: pill, radius: 16 } }),
      { rect: { left: 100, top: 90, right: 260, bottom: 122 }, radius: 16 },
    );
  });

  test("nothing laid out measures nothing", async () => {
    assert.deepEqual(await measurePressed(null), {
      rect: undefined,
      radius: undefined,
    });
  });
});
