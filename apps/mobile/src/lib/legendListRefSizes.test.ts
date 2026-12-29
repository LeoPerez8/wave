import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LegendListRef } from "@legendapp/list/react-native";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A pushed playlist's list changes height in two places when the text or display size changes:
// its rows and its head. Anchoring only the first row's top lost the place inside the row and,
// when the head changed by a little, moved the list up one row per size round trip (#2833).

const phone = { fontScale: 1, width: 411, header: 300, row: 56 };
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  nativeFabricUIManager: {},
  __phone: phone,
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: clearTimeout,
});

const react = JSON.stringify(import.meta.resolve("react"));
const phoneBuild = new URL("react-native.mjs", import.meta.resolve("@legendapp/list/react-native"));
const [{ LegendList }] = await loadWithStubs<[typeof import("@legendapp/list/react-native")]>(
  [phoneBuild.href],
  {
    "react-native": stubModule(`
      import { createElement, useImperativeHandle } from ${react};
      const View = ({ ref, ...props }) => {
        useImperativeHandle(ref, () => ({
          getBoundingClientRect: () => ({ x: 0, y: 0, width: 400, height: props.style?.height ?? globalThis.__phone.row }),
          measure: done => {
            const h = typeof props.style?.height === "number" ? props.style.height : globalThis.__phone.row;
            done(0, 0, 400, h);
          },
        }), []);
        return createElement("view", props);
      };
      const ScrollView = ({ ref, ...props }) => {
        useImperativeHandle(ref, () => ({
          getBoundingClientRect: () => ({ x: 0, y: 0, width: 400, height: 800 }),
          measure: done => done(0, 0, 400, 800),
          scrollTo({ y }) {
            props.onScroll?.({ nativeEvent: {
              contentOffset: { x: 0, y },
              contentSize: { width: 400, height: 10000 },
              layoutMeasurement: { width: 400, height: 800 },
              contentInset: { top: 0, bottom: 0, left: 0, right: 0 },
              zoomScale: 1,
            } });
          },
        }), []);
        return createElement("scroll", props);
      };
      export { View, ScrollView };
      export const Text = "text", RefreshControl = "refresh";
      export const Animated = {
        Value: class { constructor(v) { this.value = v; } setValue(v) { this.value = v; } interpolate() { return this; } },
        View, ScrollView, event: () => () => {}, createAnimatedComponent: c => c,
      };
      export const Dimensions = { get: () => ({ width: 400, height: 800 }) };
      export const I18nManager = { isRTL: false };
      export const PixelRatio = { get: () => 3, roundToNearestPixel: s => s };
      export const Platform = { OS: "android", select: c => c.android ?? c.default };
      export const StyleSheet = { create: s => s, flatten: s => Object.assign({}, ...[s].flat(9).filter(Boolean)) };
      export const unstable_batchedUpdates = run => run();
    `),
  },
);

const [{ useLegendListRef }] = await loadWithStubs<[typeof import("./legendListRef.ts")]>(
  [import.meta.resolve("./legendListRef.ts")],
  {
    "react-native": stubModule(
      `export const useWindowDimensions = () => ({ ...globalThis.__phone, height: 800 });`,
    ),
  },
);

const data = Array.from({ length: 100 }, (_, index) => `song ${index}`);

function App() {
  const ref = useLegendListRef();
  return createElement(LegendList<string>, {
    ref,
    data,
    keyExtractor: (song) => song,
    renderItem: () => null,
    getFixedItemSize: () => phone.row,
    recycleItems: true,
    estimatedItemSize: phone.row,
    estimatedListSize: { width: 400, height: 800 },
    ListHeaderComponent: phone.header > 0 ? createElement("header") : null,
    ListHeaderComponentStyle: { height: phone.header },
  });
}

const layOut = (tree: ReactTestRenderer, headerHeight: number) => {
  act(() => {
    tree.root
      .findAll(({ props }) => typeof props.onLayout === "function")
      .forEach(({ props }) => {
        const isHeader = phone.header > 0 && props.style?.height === phone.header;
        if (isHeader) {
          props.onLayout({
            nativeEvent: { layout: { height: headerHeight, width: 400, x: 0, y: 0 } },
          });
        } else {
          props.onLayout({ nativeEvent: { layout: { height: 800, width: 400, x: 0, y: 0 } } });
        }
      });
  });
};

const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)));

interface Place {
  readonly first: number;
  readonly scroll: number;
  /** The first row's top relative to the viewport's top. */
  readonly top: number;
}

const mount = async (
  offset: number,
): Promise<{
  tree: ReactTestRenderer;
  handle: LegendListRef;
  place: () => Place;
}> => {
  let tree!: ReactTestRenderer;
  act(() => void (tree = create(createElement(App))));
  layOut(tree, phone.header);
  const handle = (tree.root.findByType(LegendList as never).props.ref as { current: LegendListRef })
    .current;
  await act(async () => {
    await handle.scrollToOffset({ offset, animated: false });
  });
  await flush();
  return {
    tree,
    handle,
    place: () => {
      const state = handle.getState() as ReturnType<LegendListRef["getState"]> & {
        readonly headerSize?: number;
      };
      const first = state.start;
      const top = (state.headerSize ?? 0) + (state.positionAtIndex(first) ?? 0) - state.scroll;
      return { first, scroll: state.scroll, top };
    },
  };
};

const change = async (tree: ReactTestRenderer, next: Partial<typeof phone>) => {
  Object.assign(phone, next);
  act(() => tree.update(createElement(App)));
  layOut(tree, phone.header);
  await flush();
};

const roundTrips = async (
  tree: ReactTestRenderer,
  text: Partial<typeof phone>,
  back: Partial<typeof phone>,
  trips = 5,
) => {
  for (let trip = 0; trip < trips; trip++) {
    await change(tree, text);
    await change(tree, back);
  }
};

test("a playlist keeps its first row and place in it after text size round trips", async () => {
  Object.assign(phone, { fontScale: 1, width: 411, header: 300, row: 56 });
  // In the middle of a row, and exactly at a row's top.
  for (const offset of [1000, 972]) {
    const { tree, place } = await mount(offset);
    const before = place();
    assert.equal(before.first, 12);
    await roundTrips(
      tree,
      { fontScale: 1.3, header: 330, row: 70 },
      { fontScale: 1, header: 300, row: 56 },
    );
    assert.deepEqual(place(), before, `offset ${offset}`);
    act(() => tree.unmount());
  }
});

test("a playlist keeps its first row and place in it after display size round trips", async () => {
  Object.assign(phone, { fontScale: 1, width: 411, header: 300, row: 56 });
  const { tree, place } = await mount(1000);
  const before = place();
  await roundTrips(tree, { width: 360, header: 260 }, { width: 411, header: 300 });
  assert.deepEqual(place(), before);
  act(() => tree.unmount());
});

test("a list without a head also keeps the place inside its first row", async () => {
  Object.assign(phone, { fontScale: 1, width: 411, header: 0, row: 56 });
  const { tree, place } = await mount(1000);
  const before = place();
  assert.equal(before.first, 17);
  await roundTrips(tree, { fontScale: 1.3, row: 70 }, { fontScale: 1, row: 56 });
  assert.deepEqual(place(), before);
  act(() => tree.unmount());
});
