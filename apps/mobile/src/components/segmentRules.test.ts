import assert from "node:assert/strict";
import { test } from "node:test";

import { segmentAccessibility, segmentLook, segmentSelects } from "./segmentRules.ts";

test("a choice of view reads as a radio group, each segment checked or not", () => {
  assert.deepEqual(segmentAccessibility("radio", true), {
    group: "radiogroup",
    segment: "radio",
    state: { checked: true, selected: true },
  });
  assert.deepEqual(segmentAccessibility("radio", false).state, {
    checked: false,
    selected: false,
  });
});

test("a choice of page reads as a tab list, each tab selected or not", () => {
  assert.deepEqual(segmentAccessibility("tab", true), {
    group: "tablist",
    segment: "tab",
    state: { selected: true },
  });
  assert.deepEqual(segmentAccessibility("tab", false).state, { selected: false });
});

test("pressing the selected segment selects nothing, unless the control repeats", () => {
  assert.equal(segmentSelects({ pressed: "week", selected: "month" }), true);
  assert.equal(segmentSelects({ pressed: "month", selected: "month" }), false);
  assert.equal(segmentSelects({ pressed: "online", selected: "online", repeat: true }), true);
  assert.equal(segmentSelects({ pressed: "microphone", selected: null }), true);
});

test("the selected segment is a teal pill with on-accent ink; the rest graphite on the track", () => {
  assert.deepEqual(segmentLook(true), { pill: 1, ink: "on-accent", tone: "onAccent" });
  assert.deepEqual(segmentLook(false), { pill: 0, ink: "secondary", tone: "secondary" });
});

test("DJ layers the active pill over fill on screen and over the inset ground on its Home card", () => {
  assert.deepEqual(segmentLook(true, "screen"), {
    pill: 0.1,
    ink: "foreground",
    tone: "foreground",
  });
  assert.deepEqual(segmentLook(true, "card"), { pill: 0.2, ink: "foreground", tone: "foreground" });
  assert.deepEqual(segmentLook(false, "screen"), { pill: 0, ink: "secondary", tone: "secondary" });
});
