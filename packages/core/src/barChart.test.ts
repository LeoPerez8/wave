import assert from "node:assert/strict";
import { test } from "node:test";

import { chartAxis, chartBarAt, chartShade } from "./index.ts";

const MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];
const YEARS = Array.from({ length: 12 }, (_, i) => String(2015 + i));

test("one label a bar sits centred under its bar", () => {
  const axis = chartAxis(MONTHS, 12, 336, 1);
  assert.deepEqual(
    axis.map((label) => label.text),
    MONTHS,
  );
  assert.deepEqual(axis[2], { text: "M", left: 56, width: 28, align: "center" });
});

test("fewer labels than bars spread from the chart's start to its end", () => {
  const axis = chartAxis(["Nov 26", "Dec 10", "Dec 25"], 30, 336, 1);
  assert.deepEqual(axis, [
    { text: "Nov 26", left: 0, width: 168, align: "left" },
    { text: "Dec 10", left: 84, width: 168, align: "center" },
    { text: "Dec 25", left: 168, width: 168, align: "right" },
  ]);
});

test("labels that would touch thin out instead of being cut", () => {
  const shown = (scale: number) => chartAxis(YEARS, 12, 336, scale).map((label) => label.text);
  assert.deepEqual(shown(1), ["2016", "2018", "2020", "2022", "2024", "2026"]);
  assert.deepEqual(shown(2), ["2017", "2020", "2023", "2026"]);
  for (const scale of [1, 1.3, 2])
    for (const { left, width } of chartAxis(YEARS, 12, 336, scale))
      assert.ok(left >= 0 && left + width <= 336.001);
});

test("thinned labels between the ends keep both ends", () => {
  const axis = chartAxis(["November 26", "December 10", "December 25"], 30, 336, 2);
  assert.deepEqual(
    axis.map(({ text, align }) => [text, align]),
    [
      ["November 26", "left"],
      ["December 25", "right"],
    ],
  );
});

test("a chart with no bars or no labels has no axis", () => {
  assert.deepEqual(chartAxis([], 0, 336, 1), []);
  assert.deepEqual(chartAxis([], 5, 336, 1), []);
});

test("a tap opens the bar under the finger", () => {
  assert.equal(chartBarAt([true, true, true, true], 336, 100), 1);
  assert.equal(chartBarAt([true, true], 336, 336), 1);
});

test("a tap on a bar with nothing to open takes a close neighbour, never a far one", () => {
  const bars = Array.from({ length: 30 }, (_, i) => i === 10);
  assert.equal(chartBarAt(bars, 336, 11.2 * 12), 10);
  assert.equal(chartBarAt(bars, 336, 11.2 * 20), null);
  assert.equal(chartBarAt([false, true], 336, 40), null);
});

test("a shade goes from the background to the theme's colour", () => {
  assert.equal(chartShade("#ffffff", "#000000", 1), "#ffffff");
  assert.equal(chartShade("#ffffff", "#000000", 0), "#000000");
});
