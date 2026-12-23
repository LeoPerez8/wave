/** When a playlist's pill leaves: the wait after the owner's scroll, on either list (#851, #2661). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import type { NativeScrollState } from "./followOwnerScroll.ts";

/** The waits started, each ended by the test as its second passes. */
const ui = {
  started: 0,
  end: null as (() => void) | null,
  scrolled: null as ((event: { eventName: string }) => void) | null,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, pillWaitTest: ui });
const react = JSON.stringify(import.meta.resolve("react"));
const [{ useGoToSuggestionsPill }] = await loadWithStubs<
  [typeof import("./useGoToSuggestionsPill.ts")]
>([import.meta.resolve("./useGoToSuggestionsPill.ts")], {
  "react-native-reanimated": stubModule(`
    import { useState } from ${react};
    const ui = globalThis.pillWaitTest;
    export const ReduceMotion = { Never: "never" };
    export const useSharedValue = (first) => useState(() => {
      let value = first;
      return { get: () => value, set: (next) => { if (typeof next !== "function") value = next; } };
    })[0];
    export const cancelAnimation = () => { ui.end = null; };
    export const withTiming = (_to, _how, done) => done;
    export const withDelay = (_ms, done) => {
      ui.started++;
      ui.end = () => { ui.end = null; done(true); };
      return () => {};
    };
    export const useEvent = (handler) => { ui.scrolled = handler; return handler; };
  `),
  "react-native-worklets": stubModule("export const scheduleOnUI = (work) => work();"),
  "./followOwnerScroll": stubModule("export const followOwnerScroll = () => () => {};"),
});

type Pill = ReturnType<typeof useGoToSuggestionsPill>;
const withPill = async (run: (pill: Pill) => void) => {
  Object.assign(ui, { started: 0, end: null });
  const pills: Pill[] = [];
  function Screen() {
    pills.push(useGoToSuggestionsPill({} as never));
    return null;
  }
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(Screen));
  });
  run(pills.at(-1)!);
  await act(() => tree.unmount());
};
const native = (pill: Pill, ...states: NativeScrollState[]) => states.forEach(pill.scrollState);

test("the native list's rest starts the wait, and its end hides the pill", () =>
  withPill((pill) => {
    native(pill, "dragging", "settling");
    assert.equal(ui.started, 0);
    native(pill, "idle");
    assert.deepEqual([pill.phase.get(), ui.started], ["gliding", 1]);
    ui.end!();
    assert.equal(pill.phase.get(), "hidden");
  }));

test("a tap's own scroll on the native list never starts the wait again", () =>
  withPill((pill) => {
    native(pill, "dragging", "idle");
    pill.tapped();
    native(pill, "settling", "idle");
    assert.deepEqual([pill.phase.get(), ui.started], ["tapped", 1]);
    ui.end!();
    assert.equal(pill.phase.get(), "hidden", "the wait it had runs out");
  }));

test("a tap while the native list still glides waits from the tap", () =>
  withPill((pill) => {
    native(pill, "dragging", "settling");
    pill.tapped();
    assert.equal(ui.started, 1);
    native(pill, "settling", "idle");
    assert.equal(ui.started, 1);
    ui.end!();
    assert.equal(pill.phase.get(), "hidden");
  }));

test("on the other list each scroll restarts the wait, until a tap", () =>
  withPill((pill) => {
    const heard = (name: string) => ui.scrolled!({ eventName: `1${name}` });
    heard("onScrollBeginDrag");
    heard("onScrollEndDrag");
    heard("onScroll");
    assert.equal(ui.started, 2);
    pill.tapped();
    heard("onScroll");
    assert.equal(ui.started, 2);
    ui.end!();
    assert.equal(pill.phase.get(), "hidden");
  }));
