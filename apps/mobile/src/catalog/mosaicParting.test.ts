import assert from "node:assert/strict";
import { test } from "node:test";

import { partedCover } from "./mosaicParting.ts";

const PLACES = [0, 1, 2, 3];
const covers = (progress: number) => PLACES.map((at) => partedCover(progress, at, 48, 336));

test("the four covers are one mosaic at both ends of the way", () => {
  for (const progress of [0, 0.12, 0.9, 1])
    assert.deepEqual(
      covers(progress).map(({ left, top, side, corner }) =>
        [left, top, side, corner].map((each) => Math.round(each * 1e6) / 1e6),
      ),
      [
        [0, 0, 168, 0],
        [168, 0, 168, 0],
        [0, 168, 168, 0],
        [168, 168, 168, 0],
      ],
    );
});

test("on the way they part by the same gap both ways, inside the mosaic", () => {
  for (const progress of [0.2, 0.4, 0.51, 0.7]) {
    const [first, right, below, last] = covers(progress) as ReturnType<typeof covers>;
    const gap = right!.left - first!.side;
    assert.ok(gap > 0 && gap < 336 / 4, `a gap at ${progress}`);
    assert.ok(Math.abs(below!.top - first!.side - gap) < 1e-9);
    assert.ok(Math.abs(last!.left + last!.side - 336) < 1e-9);
    assert.ok(first!.corner > 0);
  }
});
