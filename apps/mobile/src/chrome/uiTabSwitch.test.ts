import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The bar's worklet hands each tap to JS, and the tab's Pressable presses too (#1601): one tap,
// two reports, whichever comes first. The first switches; the second is the same tap.

const [ui] = await loadWithStubs<[typeof import("./uiTabSwitch.ts")]>(
  [import.meta.resolve("./uiTabSwitch.ts")],
  {
    ...nativeStubs(),
    "@/lib/timing": stubModule(
      `export const activeTiming = () => null; export const timingUiStarted = () => {};`,
    ),
  },
);

test("a tap's two reports switch once, whichever comes first", () => {
  assert.equal(ui.firstReportOfTap("library", "ui"), true);
  assert.equal(ui.firstReportOfTap("library", "press"), false);
  assert.equal(ui.firstReportOfTap("songs", "press"), true);
  assert.equal(ui.firstReportOfTap("songs", "ui"), false);
});

test("a press no touch made (a screen reader's, a key's) still switches, and so does the next tap", () => {
  assert.equal(ui.firstReportOfTap("albums", "press"), true);
  assert.equal(ui.firstReportOfTap("albums", "press"), true);
  assert.equal(ui.firstReportOfTap("library", "ui"), true);
  assert.equal(ui.firstReportOfTap("library", "press"), false);
});

test("the UI thread is ahead of JS while a tap it showed is unheard", () => {
  ui.attachedOnUi.set(["index", "library"]);
  assert.equal(ui.uiTapsAhead(), false);
  assert.equal(ui.seeTabOnUi("library"), true);
  assert.equal(ui.seenTab.get(), "library");
  assert.equal(ui.uiTapsAhead(), true);
  ui.heardUiTap();
  assert.equal(ui.uiTapsAhead(), false);
  // A tab not attached: the highlight moves, the tab shows as JS commits it.
  assert.equal(ui.seeTabOnUi("albums"), false);
  ui.committedTab.set("library");
  ui.uiSwitching.set(true);
  assert.equal(ui.shownOnUi("library"), true);
  assert.equal(ui.shownOnUi("albums"), false);
  ui.heardUiTap();
});

test("JS catching up to several UI lifts never navigates twice for a late press", () => {
  assert.equal(ui.firstReportOfTap("index", "ui"), true);
  assert.equal(ui.firstReportOfTap("library", "ui"), true);
  assert.equal(ui.firstReportOfTap("index", "ui"), true);
  assert.equal(ui.firstReportOfTap("index", "press"), false);
  assert.equal(ui.firstReportOfTap("library", "press"), false);
  assert.equal(ui.firstReportOfTap("index", "press"), false);
});
