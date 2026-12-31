import assert from "node:assert/strict";
import { test } from "node:test";

import {
  RING_SIZE,
  unrolledSlice,
  unrollHeight,
  unrollMiddle,
  UNROLL_PAD,
} from "./storageUnroll.ts";

const WIDTH = 336;
const SLICES = [
  [0, 0.03],
  [0.03, 0.1],
  [0.1, 0.7],
  [0.7, 1],
] as const;

/** A path's two ends, its radius and whether it takes the long way round. */
const read = (path: string) => {
  const numbers = path.match(/-?[\d.]+/g)!.map(Number);
  const arc = path.includes("A");
  const [x1, y1] = numbers as [number, number];
  const [x2, y2] = numbers.slice(-2) as [number, number];
  return { x1, y1, x2, y2, radius: arc ? numbers[2]! : null, large: arc && numbers[5] === 1 };
};
const slicesAt = (at: number) =>
  SLICES.map(([start, end], index) =>
    read(unrolledSlice(at, WIDTH, start, end, index === SLICES.length - 1)),
  );

test("it starts as a ring, every slice on one circle that all but closes", () => {
  const slices = slicesAt(0);
  const radius = slices[0]!.radius!;
  assert.ok(slices.every((slice) => slice.radius === radius));
  assert.ok(Math.abs(2 * radius + 4.5 - RING_SIZE) < 0.02);
  const centre = { x: WIDTH / 2 + UNROLL_PAD, y: UNROLL_PAD + radius };
  for (const { x1, y1, x2, y2 } of slices) {
    assert.ok(Math.abs(Math.hypot(x1 - centre.x, y1 - centre.y) - radius) < 0.05);
    assert.ok(Math.abs(Math.hypot(x2 - centre.x, y2 - centre.y) - radius) < 0.05);
  }
  const [first, last] = [slices[0]!, slices.at(-1)!];
  assert.ok(Math.hypot(first.x1 - last.x2, first.y1 - last.y2) < 2);
  assert.deepEqual(
    slices.map(({ large }) => large),
    [false, false, true, false],
  );
});

test("it ends as a straight bar as wide as its place", () => {
  const slices = slicesAt(1);
  assert.ok(
    slices.every(({ y1, y2, radius }) => y1 === UNROLL_PAD && y2 === y1 && radius === null),
  );
  assert.equal(slices[0]!.x1, UNROLL_PAD);
  assert.equal(slices.at(-1)!.x2, WIDTH + UNROLL_PAD);
});

test("on the way it stays inside its box, and its slices in their order", () => {
  for (const width of [280, WIDTH, 560])
    for (let at = 0; at <= 1; at += 0.02)
      for (const [index, [start, end]] of SLICES.entries()) {
        const { x1, y1, x2, y2 } = read(
          unrolledSlice(at, width, start, end, index === SLICES.length - 1),
        );
        for (const x of [x1, x2])
          assert.ok(x >= UNROLL_PAD - 0.01 && x <= width + UNROLL_PAD + 0.01);
        for (const y of [y1, y2]) assert.ok(y - UNROLL_PAD <= unrollHeight(width), `${at} ${y}`);
      }
});

test("its middle goes from the ring's place to the bar's", () => {
  const [ring, bar] = [
    { x: 340, y: 300 },
    { x: 192, y: 500 },
  ];
  assert.deepEqual(unrollMiddle(0, ring, bar), ring);
  assert.deepEqual(unrollMiddle(1, ring, bar), bar);
});
