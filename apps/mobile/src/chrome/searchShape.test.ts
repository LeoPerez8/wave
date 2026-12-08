import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// Tapping the Search pill grows it leftwards into the field while the tabs pill shrinks into the
// round pill, over the fixed 140 ms with the app's ease; leaving Search plays it back. With
// Remove animations on, the bar changes shape at once (#1947).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = {
  reduceMotion: false,
  /** Each animation started: where to, how long, with what ease. */
  timed: [] as { to: number; duration: number; easing: unknown }[],
};
Object.assign(globalThis, { __searchShapeTest: harness });
const h = "globalThis.__searchShapeTest";
const react = JSON.stringify(import.meta.resolve("react"));

const [{ useSearchShape }] = await loadWithStubs<[typeof import("./searchShape.ts")]>(
  [import.meta.resolve("./searchShape.ts")],
  {
    ...nativeStubs(),
    "./chrome": stubModule(`export const chrome = { tabBar: 64, gap: 8 };`),
    // Styles read live, as the UI thread applies them; an animation is recorded and lands at its end.
    "react-native-reanimated": stubModule(
      `import { useState } from ${react};
       export const Easing = { out: (ease) => "out(" + ease + ")", exp: "exp" };
       export const useReducedMotion = () => ${h}.reduceMotion;
       export const useSharedValue = (initial) => useState(() => {
         let value = initial;
         return { get: () => value, set: (next) => { value = next; } };
       })[0];
       export const useAnimatedStyle = (read) => {
         const [box] = useState(() => ({}));
         box.read = read;
         return new Proxy({}, { get: (_, key) => box.read()[key] });
       };
       export const withTiming = (to, config) => {
         ${h}.timed.push({ to, duration: config.duration, easing: config.easing });
         return to;
       };`,
    ),
  },
);

type Pill = { flexGrow: number; flexBasis: number };
type Shape = { tabs: Pill; search: Pill };
const drawnShape: { now?: Shape } = {};
const keep = (shape: Shape) => {
  drawnShape.now = shape;
};

const Probe = ({ search }: { search: boolean }) => {
  keep(useSearchShape(search) as never);
  return null;
};

/** The bar's two pills' growth, as the UI thread would draw them now. */
const pills = () => ({
  tabs: drawnShape.now!.tabs.flexGrow,
  search: drawnShape.now!.search.flexGrow,
});

const drawn = async (search: boolean) => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(Probe, { search }));
  });
  return {
    show: (next: boolean) => act(() => renderer!.update(createElement(Probe, { search: next }))),
    close: () => act(() => renderer!.unmount()),
  };
};

test("the bar opens on the shape it's on, without animating", async () => {
  harness.timed.length = 0;
  const bar = await drawn(false);
  assert.deepEqual(pills(), { tabs: 1, search: 0 });
  assert.deepEqual(harness.timed, []);
  await bar.close();
  const onSearch = await drawn(true);
  assert.deepEqual(pills(), { tabs: 0, search: 1 });
  assert.deepEqual(harness.timed, []);
  await onSearch.close();
});

test("on Search the Search pill grows into the field over 140 ms with the app's ease, and back", async () => {
  harness.timed.length = 0;
  const bar = await drawn(false);
  try {
    await bar.show(true);
    assert.deepEqual(harness.timed, [{ to: 1, duration: 140, easing: "out(exp)" }]);
    assert.deepEqual(pills(), { tabs: 0, search: 1 });
    await bar.show(false);
    assert.deepEqual(harness.timed.at(-1), { to: 0, duration: 140, easing: "out(exp)" });
    assert.deepEqual(pills(), { tabs: 1, search: 0 });
  } finally {
    await bar.close();
  }
});

test("both pills start from the round pill's width, so the row stays full", async () => {
  const bar = await drawn(false);
  try {
    assert.equal(drawnShape.now!.tabs.flexBasis, drawnShape.now!.search.flexBasis);
    assert.ok(drawnShape.now!.tabs.flexBasis > 0);
  } finally {
    await bar.close();
  }
});

test("with Remove animations on, the bar changes shape at once", async () => {
  harness.reduceMotion = true;
  harness.timed.length = 0;
  const bar = await drawn(false);
  try {
    await bar.show(true);
    assert.deepEqual(harness.timed, []);
    assert.deepEqual(pills(), { tabs: 0, search: 1 });
    await bar.show(false);
    assert.deepEqual(harness.timed, []);
    assert.deepEqual(pills(), { tabs: 1, search: 0 });
  } finally {
    await bar.close();
    harness.reduceMotion = false;
  }
});
