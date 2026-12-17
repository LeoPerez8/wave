import assert from "node:assert/strict";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { test } from "node:test";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The bar's worklet hands each tap to JS, and the tab's Pressable presses too (#1601): one tap,
// two reports, whichever comes first. The first switches; the second is the same tap.

const [ui, switches] = await loadWithStubs<
  [typeof import("./uiTabSwitch.ts"), typeof import("./tabSwitches.ts")]
>([import.meta.resolve("./uiTabSwitch.ts"), import.meta.resolve("./tabSwitches.ts")], {
  ...nativeStubs(),
  "@/perf/perf": stubModule("export const perfMark = () => {};"),
  "@/lib/timing": stubModule(
    `export const beginTiming = () => {}; export const timingResponse = () => {}; export const timingTransitionEnd = () => {}; export const activeTiming = () => null; export const timingUiStarted = () => {};`,
  ),
});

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
  assert.equal(ui.shownOnUi("library", ui.tabSelection), true);
  assert.equal(ui.shownOnUi("albums", ui.tabSelection), false);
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

test("native activations reconcile only the last lift, without turning a reversal into a re-tap", () => {
  ui.uiSwitching.set(true);
  ui.committedTab.set("index");
  ui.seenTab.set("index");
  ui.attachedOnUi.set(["index", "library"]);
  const first = ui.activateTab("library");
  assert.equal(ui.shownOnUi("library", ui.tabSelection), true);
  const last = ui.activateTab("index");
  assert.equal(ui.shownOnUi("index", ui.tabSelection), true);
  assert.equal(ui.acceptActivation(first), false);
  assert.equal(ui.acceptActivation(last), false);
  assert.equal(ui.uiTapsAhead(), false);
  const again = ui.activateTab("index");
  assert.equal(ui.acceptActivation(again), true);
  assert.equal(ui.acceptActivation(again), false);
});

test("a deep link interrupts a native switch and cancels its delayed reversal", async () => {
  ui.uiSwitching.set(true);
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  let host!: ReturnType<typeof switches.useTabSwitches>;
  function Probe() {
    host = switches.useTabSwitches(() => {}, true, true);
    return null;
  }
  const routes: string[] = [];
  const trigger = {
    switchTab: (name: string) => routes.push(name),
    press: () => routes.push("top"),
  };
  let screen!: ReactTestRenderer;
  await act(() => {
    screen = create(createElement(Probe));
  });
  try {
    host.shown("index");
    host.tap("library", trigger, ui.activateTab("library"));
    host.tap("index", trigger, ui.activateTab("index"));
    host.shown("artists");
    assert.deepEqual(routes, ["library"]);
    assert.equal(ui.shownOnUi("artists", ui.tabSelection), true);
    const late = ui.activateTab("library");
    host.shown(null);
    host.tap("library", trigger, late);
    host.shown("playlists");
    assert.deepEqual(routes, ["library"]);
    assert.equal(ui.shownOnUi("playlists", ui.tabSelection), true);
    host.tap("playlists", trigger, ui.activateTab("playlists"));
    assert.deepEqual(routes, ["library", "top"]);
  } finally {
    await act(() => screen.unmount());
  }
});
