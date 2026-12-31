import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const HARNESS = "__magicQueueCarouselTest";
const shared = `globalThis.${HARNESS}`;
const reactModule = JSON.stringify(import.meta.resolve("react"));

interface Harness {
  scrollHandlers: number;
  scrollViewsMounted: number;
  scrollViewsUnmounted: number;
  reduced: boolean;
  timed: number[];
  /** The UI thread is behind: a shared value still reads as it was. */
  stuck: boolean;
}

const harness: Harness = {
  scrollHandlers: 0,
  scrollViewsMounted: 0,
  scrollViewsUnmounted: 0,
  reduced: false,
  timed: [],
  stuck: false,
};
Object.assign(globalThis, { [HARNESS]: harness });

const [{ CarouselPageDots, MagicQueueCarousel }] = await loadWithStubs<
  [typeof import("./MagicQueueCarousel.tsx")]
>([import.meta.resolve("./MagicQueueCarousel.tsx")], {
  ...nativeStubs(),
  "react-native-reanimated": stubModule(`
      import { useMemo, useRef, useState } from ${reactModule};
      export default { View: "AnimatedView" };
      export const Easing = { out: (ease) => ease, cubic: "cubic" };
      export const useReducedMotion = () => ${shared}.reduced;
      export const interpolateColor = (at, _input, colors) => colors[Math.round(at)];
      export const withTiming = (value) => { ${shared}.timed.push(value); return value; };
      export const useAnimatedStyle = (style) => ({ read: style });
      export const useAnimatedRef = () => useRef({ scrollTo: () => {} });
      export const useSharedValue = (initial) =>
        useState(() => {
          let value = initial;
          return { get: () => value, set: (next) => { if (!${shared}.stuck) value = next; } };
        })[0];
      export const useAnimatedScrollHandler = (handler, deps = []) =>
        useMemo(() => {
          ${shared}.scrollHandlers += 1;
          return Object.assign((event) => handler.onScroll(event), handler);
        }, deps);
    `),
  "react-native-worklets": stubModule(`
      export const scheduleOnRN = (fn, ...args) => fn(...args);
    `),
  "@/catalog/grid": stubModule(`export const CELL = 8; export const grid = { margin: 16 };`),
  "@/motion/HeldScrollLock": stubModule(`
      import { createElement, useEffect } from ${reactModule};
      export const HeldAnimatedScrollView = (props) => {
        useEffect(() => {
          ${shared}.scrollViewsMounted += 1;
          return () => { ${shared}.scrollViewsUnmounted += 1; };
        }, []);
        return createElement("ScrollView", props, props.children);
      };
    `),
  "@/lib/stagedCount": stubModule(`
      export const useStagedCount = (plan) => plan.at(-1) ?? 0;
    `),
});

const onIndex = () => {};

test("subpixel layout width changes do not remount the carousel or re-register its scroll handler", () => {
  Object.assign(harness, {
    scrollHandlers: 0,
    scrollViewsMounted: 0,
    scrollViewsUnmounted: 0,
  });
  let pageMounts = 0;
  function TrackedPage({ id }: { id: string }) {
    useEffect(() => {
      pageMounts += 1;
    }, []);
    return createElement("text", null, id);
  }
  const pages = [
    { key: "page-0", content: createElement(TrackedPage, { id: "0" }) },
    { key: "page-1", content: createElement(TrackedPage, { id: "1" }) },
  ];

  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(
        createElement(MagicQueueCarousel, {
          pages,
          index: 0,
          onIndex,
          width: 360.72727272727275,
        }),
      );
    });
    assert.equal(harness.scrollViewsMounted, 1);
    assert.equal(harness.scrollViewsUnmounted, 0);
    assert.equal(pageMounts, 2);
    assert.equal(harness.scrollHandlers, 1);

    // Float32 / 1-px Android layout rounding: carousel must stay mounted and keep its handler.
    act(() => {
      renderer!.update(
        createElement(MagicQueueCarousel, {
          pages,
          index: 0,
          onIndex,
          width: 360.7272644042969,
        }),
      );
    });
    act(() => {
      renderer!.update(
        createElement(MagicQueueCarousel, {
          pages,
          index: 0,
          onIndex,
          width: 360.35,
        }),
      );
    });
    assert.equal(harness.scrollViewsMounted, 1, "subpixel width must not remount scroll view");
    assert.equal(harness.scrollViewsUnmounted, 0, "subpixel width must not unmount scroll view");
    assert.equal(pageMounts, 2, "subpixel width must not remount pages");
    assert.equal(harness.scrollHandlers, 1, "subpixel width must not re-register scroll worklet");

    // A genuine resize (>= 1 dp) still restarts the carousel at the new width.
    act(() => {
      renderer!.update(
        createElement(MagicQueueCarousel, {
          pages,
          index: 0,
          onIndex,
          width: 420,
        }),
      );
    });
    assert.equal(harness.scrollViewsMounted, 2);
    assert.equal(harness.scrollViewsUnmounted, 1);
  } finally {
    act(() => renderer?.unmount());
  }
});

test("the mixes' and playlists' row keeps only the pages near the one in sight, and a long row five dots", () => {
  const pages = Array.from({ length: 20 }, (_, place) => ({
    key: `page-${place}`,
    content: createElement("text", null, String(place)),
  }));
  const row = (index: number, liquid?: "mixes") =>
    createElement(MagicQueueCarousel, { pages, index, onIndex, width: 360, liquid });
  let renderer!: ReactTestRenderer;
  const shown = () => renderer.root.findAllByType("text" as never).map((page) => page.children[0]);
  act(() => {
    renderer = create(row(0, "mixes"));
  });
  assert.deepEqual(shown(), ["0", "1", "2"]);
  act(() => renderer.update(row(10, "mixes")));
  assert.deepEqual(shown(), ["8", "9", "10", "11", "12"]);
  act(() => renderer.update(row(10)));
  assert.equal(shown().length, 20, "the other rows keep every page");
  act(() => renderer.unmount());
});

test("a page chosen from outside eases the indicator, and a finger takes it back", () => {
  const pages = [0, 1].map((place) => ({
    key: `page-${place}`,
    content: createElement("text", null, String(place)),
  }));
  let at = 0;
  const position = { get: () => at, set: (value: number) => (at = value) };
  const row = (index: number) =>
    createElement(MagicQueueCarousel, {
      pages,
      index,
      onIndex,
      width: 368,
      position: position as never,
    });
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(row(0));
  });
  const scrolls = () => renderer.root.findByType("ScrollView" as never).props.onScroll;
  harness.timed = [];
  act(() => renderer.update(row(1)));
  assert.deepEqual(harness.timed, [1]);
  at = 0.4;
  act(() => scrolls()({ contentOffset: { x: 400 } }));
  assert.equal(at, 0.4, "the row's own jump leaves the indicator on its way");
  act(() => {
    scrolls().onBeginDrag();
    scrolls()({ contentOffset: { x: 300 } });
  });
  assert.equal(at, 0.75);
  harness.reduced = true;
  harness.timed = [];
  act(() => renderer.update(row(0)));
  assert.deepEqual([at, harness.timed], [0, []]);
  harness.reduced = false;
  act(() => renderer.unmount());
});

test("the dots draw at most five, and the pill moves to the page in sight unless animations are off", () => {
  let renderer!: ReactTestRenderer;
  const row = (index: number) =>
    createElement(CarouselPageDots, { count: 20, index, label: "", onIndex });
  const dots = () =>
    renderer.root
      .findAllByType("AnimatedView" as never)
      .map((dot) => dot.props.style[1].read())
      .filter((dot) => dot.opacity > 0)
      .map((dot) => [dot.transform[0].translateX, dot.width]);
  // The pill in the middle of the run; the dots after it sit past its extra width.
  const middle = [
    [0, 6],
    [12, 6],
    [24, 16],
    [46, 6],
    [58, 6],
  ];
  harness.timed = [];
  act(() => {
    renderer = create(row(10));
  });
  assert.deepEqual(dots(), middle);
  assert.deepEqual(harness.timed, [], "still on first show");
  act(() => renderer.update(row(11)));
  assert.deepEqual(harness.timed, [11, 9], "the pill and the run move together");
  assert.deepEqual(dots(), middle);
  // Turned on and straight back before the first move is drawn: the move back is still asked for.
  harness.timed = [];
  harness.stuck = true;
  act(() => renderer.update(row(12)));
  act(() => renderer.update(row(11)));
  assert.deepEqual(harness.timed, [12, 10, 11, 9]);
  harness.stuck = false;
  harness.timed = [];
  act(() => renderer.update(row(10)));
  harness.timed = [];
  harness.reduced = true;
  act(() => renderer.update(row(12)));
  assert.deepEqual(harness.timed, [], "no animation");
  assert.deepEqual(dots(), middle);
  harness.reduced = false;
  act(() => renderer.unmount());
});
