import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs } from "../perf/renderHarness.ts";

const [{ weekBarAt, weekLineAt }, { curveGeometry, CURVE_HEIGHT }] = await loadWithStubs<
  [typeof import("./weekPath.ts"), typeof import("./curveGeometry.ts")]
>(["./weekPath.ts", "./curveGeometry.ts"].map((path) => import.meta.resolve(path)) as never, {});

const bar = { left: 200, top: 560, right: 212, bottom: 600 };
const chart = { left: 24, top: 300 };
const { points } = curveGeometry(
  { bars: [3, 0, 5, 1, 2, 4, 6].map((value) => ({ value, playId: null, openLabel: undefined })) },
  336,
);

test("each bar's top ends on its own point of the curve before the line reaches it", () => {
  for (const [index, point] of points.entries()) {
    const start = weekBarAt(0, index, bar, point, chart);
    assert.deepEqual(
      [start.left, start.top, start.width, start.height],
      [200, 560, 12, 40],
      "it leaves from its place on Home",
    );
    const stood = weekBarAt(0.55, index, bar, point, chart);
    assert.equal(stood.top, chart.top + point.y);
    assert.equal(stood.top + stood.height, chart.top + CURVE_HEIGHT);
    assert.equal(Math.round(stood.left + stood.width / 2), Math.round(chart.left + point.x));
    assert.equal(stood.opacity, 1);
    assert.equal(weekBarAt(1, index, bar, point, chart).opacity, 0);
  }
});

test("the line is whole before the flight ends, so the chart takes its place unseen", () => {
  assert.equal(weekLineAt(0.4, 336), 0);
  assert.ok(weekLineAt(0.6, 336) < 336);
  assert.equal(weekLineAt(0.9, 336), 336);
});
