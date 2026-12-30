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
}

const harness: Harness = {
  scrollHandlers: 0,
  scrollViewsMounted: 0,
  scrollViewsUnmounted: 0,
};
Object.assign(globalThis, { [HARNESS]: harness });

const [{ CarouselPageDots, MagicQueueCarousel }] = await loadWithStubs<
  [typeof import("./MagicQueueCarousel.tsx")]
>([import.meta.resolve("./MagicQueueCarousel.tsx")], {
  ...nativeStubs(),
  "react-native-reanimated": stubModule(`
      import { useMemo, useRef, useState } from ${reactModule};
      export const useAnimatedRef = () => useRef({ scrollTo: () => {} });
      export const useSharedValue = (initial) =>
        useState(() => {
          let value = initial;
          return { get: () => value, set: (next) => { value = next; } };
        })[0];
      export const useAnimatedScrollHandler = (handler, deps = []) =>
        useMemo(() => {
          ${shared}.scrollHandlers += 1;
          return handler;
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

  act(() => {
    renderer = create(
      createElement(CarouselPageDots, { count: 20, index: 10, label: "", onIndex }),
    );
  });
  const dots = renderer.root.findAll(
    (node) => typeof node.type === "string" && node.props.style?.borderRadius !== undefined,
  );
  assert.equal(dots.length, 5);
  act(() => renderer.unmount());
});
