import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs } from "../perf/renderHarness.ts";

const [{ COVER_LEFT, decadeColumnAt, decadeCoverTop, decadePieceAt, decadeRows }] =
  await loadWithStubs<[typeof import("./decadePath.ts")]>(
    [import.meta.resolve("./decadePath.ts")],
    {},
  );

type Drawn = { readonly transform: readonly object[]; readonly opacity: number };
/** The box a view laid out as [top] and [height] is drawn in. */
const drawn = ({ transform }: Drawn) => {
  const {
    translateX = 0,
    translateY = 0,
    scaleX = 1,
    scaleY = 1,
  } = Object.assign({}, ...transform) as Record<string, number>;
  return { translateX, translateY, scaleX, scaleY };
};
/** Where piece [index] is drawn: it stretches from its middle. */
const pieceBox = (progress: number, index: number, rows: ReturnType<typeof decadeRows>) => {
  const height = 48 * drawn(decadePieceAt(progress, index, rows)).scaleY;
  return [decadeCoverTop(index, rows) + 24 - height / 2, height].map(
    (at) => Math.round(at * 1e6) / 1e6,
  );
};

const bar = { left: 226, top: 414, right: 250, bottom: 494 };

test("a decade splits into the rows in sight, never into more than its songs", () => {
  assert.deepEqual(decadeRows(40, 56, 178, 76, 832), { count: 12, top: 178, row: 56 });
  assert.equal(decadeRows(3, 56, 178, 76, 832).count, 3);
});

test("a scrolled page's pieces stand on the rows it shows now", () => {
  const rows = decadeRows(40, 56, 178 - 1000, 76, 832);
  assert.equal((rows.top - (178 - 1000)) % 56, 0);
  assert.ok(rows.top >= 76 && rows.top < 76 + 56);
  assert.equal(decadeRows(20, 56, 178 - 1000, 76, 832).count, 3, "up to the last song");
  assert.equal(decadeRows(1, 56, 178 - 1000, 76, 832).count, 1);
});

test("the bar leaves from its own box and becomes the column its pieces take over", () => {
  const rows = decadeRows(3, 56, 178, 76, 832);
  const leaves = decadeColumnAt(0, bar, rows, 4);
  assert.deepEqual(drawn(leaves), { translateX: 226, translateY: 414, scaleX: 1, scaleY: 1 });
  assert.equal(leaves.borderTopLeftRadius, 4);
  const whole = drawn(decadeColumnAt(0.4999, bar, rows, 4));
  assert.ok(Math.abs(whole.translateX - COVER_LEFT) < 0.01);
  assert.ok(Math.abs(whole.scaleY * 80 - 168) < 0.01 && Math.abs(whole.scaleX * 24 - 48) < 0.01);
  assert.deepEqual(
    [0, 1, 2].map((index) => pieceBox(0.5, index, rows)),
    [
      [178, 56],
      [234, 56],
      [290, 56],
    ],
  );
  assert.equal(decadePieceAt(0.5, 2, rows).opacity, 1);
  assert.equal(decadeColumnAt(0.5, bar, rows, 4).opacity, 0);
});

test("every piece has closed on its cover and gone by the end, however many", () => {
  for (const songs of [1, 2, 3, 40]) {
    const rows = decadeRows(songs, 56, 178, 76, 832);
    for (let index = 0; index < rows.count; index++) {
      assert.deepEqual(pieceBox(1, index, rows), [178 + index * 56 + 4, 48]);
      assert.ok(decadePieceAt(1, index, rows).opacity < 1e-9);
    }
  }
});

test("nothing in the flight changes its layout as it moves", () => {
  const rows = decadeRows(40, 56, 178, 76, 832);
  const moves = /^(?:transform|opacity|border\w*Radius)$/;
  for (const style of [decadeColumnAt(0.3, bar, rows, 4), decadePieceAt(0.6, 2, rows)])
    for (const property of Object.keys(style)) assert.match(property, moves);
});
