import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs } from "../perf/renderHarness.ts";

const [{ COVER_LEFT, decadeColumnAt, decadePieceAt, decadeRows }] = await loadWithStubs<
  [typeof import("./decadePath.ts")]
>([import.meta.resolve("./decadePath.ts")], {});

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
  assert.deepEqual(
    [leaves.left, leaves.top, leaves.width, leaves.height, leaves.borderTopLeftRadius],
    [226, 414, 24, 80, 4],
  );
  const whole = decadeColumnAt(0.4999, bar, rows, 4);
  assert.ok(Math.abs(whole.left - COVER_LEFT) < 0.01 && Math.abs(whole.height - 168) < 0.01);
  const pieces = [0, 1, 2].map((index) => decadePieceAt(0.5, index, rows));
  assert.deepEqual(
    pieces.map(({ top, height, opacity }) => [top, height, opacity]),
    [
      [178, 56, 1],
      [234, 56, 1],
      [290, 56, 1],
    ],
  );
  assert.equal(decadeColumnAt(0.5, bar, rows, 4).opacity, 0);
});

test("every piece has closed on its cover and gone by the end, however many", () => {
  for (const songs of [1, 2, 3, 40]) {
    const rows = decadeRows(songs, 56, 178, 76, 832);
    for (let index = 0; index < rows.count; index++) {
      const { top, height, opacity } = decadePieceAt(1, index, rows);
      assert.deepEqual([top, height], [178 + index * 56 + 4, 48]);
      assert.ok(opacity < 1e-9);
    }
  }
});
