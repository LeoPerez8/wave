import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, createRef } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LegendListRef } from "@legendapp/list/react-native";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// Wave patches Legend List (`patches/@legendapp__list@3.3.5.patch`): forgetting the rows' sizes
// used to set the content's height to 0 and then to its new height, each its own native commit.
// Android laid the list out between the two and moved it to the top (#2749). The view React Native
// keeps the scroll steady against also stood 10,000,000 dp down, so a new density moved it by
// millions of pixels, and the list with it, to its end or its top. A transform in place of that
// distance moved a list built ahead to its end: Android counts one only once a view is attached.

const heights: number[] = [];
/** What Android laid a list and its rows out at; hidden, it measures them all as 0x0. */
const laidOut = { list: 800, row: 800, rowWidth: 400, hidden: false };
/** Android's text and display size, and where the app last scrolled the list to. */
const phone = { fontScale: 1, width: 400, scroll: 0 };
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  nativeFabricUIManager: {},
  __heights: heights,
  __laidOut: laidOut,
  __phone: phone,
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: clearTimeout,
});

/** The phone's build; node resolves the package to its web one. */
const phoneBuild = new URL("react-native.mjs", import.meta.resolve("@legendapp/list/react-native"));
const react = JSON.stringify(import.meta.resolve("react"));
const [{ LegendList }, { useLegendListRef }] = await loadWithStubs<
  [typeof import("@legendapp/list/react-native"), typeof import("./legendListRef.ts")]
>([phoneBuild.href, import.meta.resolve("./legendListRef.ts")], {
  "react-native": stubModule(`
      import { createElement, useImperativeHandle } from ${react};
      class Value {
        constructor(value) { this.value = value; }
        setValue(value) { this.value = value; globalThis.__heights.push(value); }
        interpolate() { return this; }
      }
      const View = ({ ref, ...props }) => {
        useImperativeHandle(ref, () => ({
          getBoundingClientRect: () => ({ x: 0, y: 0, width: 400, height: globalThis.__laidOut.row }),
          measure: done => {
            const { hidden, row, rowWidth } = globalThis.__laidOut;
            hidden ? done(0, 0, 0, 0) : done(0, 0, rowWidth, row);
          },
        }), []);
        return createElement("view", props);
      };
      const ScrollView = ({ ref, ...props }) => {
        useImperativeHandle(ref, () => ({
          getBoundingClientRect: () => ({ x: 0, y: 0, width: 400, height: globalThis.__laidOut.list }),
          measure: done => done(0, 0, 400, globalThis.__laidOut.list),
          // Android scrolls to a whole pixel, three to a dp here.
          scrollTo: ({ y }) => void (globalThis.__phone.scroll = Math.round(y * 3) / 3),
        }), []);
        return createElement("scroll", props);
      };
      export { View, ScrollView };
      export const Text = "text", RefreshControl = "refresh";
      export const Animated = {
        Value, View, ScrollView, event: () => () => {}, createAnimatedComponent: component => component,
      };
      export const useWindowDimensions = () => ({ ...globalThis.__phone });
      export const Dimensions = { get: () => ({ width: 400, height: 800 }) };
      export const I18nManager = { isRTL: false };
      export const PixelRatio = { get: () => 3, roundToNearestPixel: size => size };
      export const Platform = { OS: "android", select: choices => choices.android ?? choices.default };
      export const StyleSheet = {
        create: styles => styles, flatten: style => Object.assign({}, ...[style].flat(9).filter(Boolean)),
      };
      export const unstable_batchedUpdates = run => run();
    `),
});

test("forgetting its rows' sizes never makes a list empty on its way to the new height", () => {
  const data = Array.from({ length: 100 }, (_, index) => `song ${index}`);
  const list = createRef<LegendListRef>();
  let height = 56;
  let tree!: ReactTestRenderer;
  const drawn = () =>
    createElement(LegendList<string>, {
      ref: list,
      data,
      keyExtractor: (song) => song,
      renderItem: () => null,
      getFixedItemSize: () => height,
      recycleItems: true,
    });
  act(() => void (tree = create(drawn())));
  assert.ok(heights.includes(5_600), "the list is as tall as its rows");

  heights.length = 0;
  height = 70;
  act(() => {
    tree.update(drawn());
    list.current!.clearCaches();
  });
  assert.ok(heights.includes(7_000), "the rows take their new size");
  assert.ok(!heights.includes(0), `the list went through no height: ${heights.join(", ")}`);
  act(() => tree.unmount());
});

for (const horizontal of [false, true]) {
  const way = horizontal ? "sideways" : "down";
  test(`neither a new density nor being attached moves what a list going ${way} is held against`, () => {
    let tree!: ReactTestRenderer;
    act(
      () =>
        void (tree = create(
          createElement(LegendList<string>, {
            data: ["song"],
            horizontal,
            keyExtractor: (song) => song,
            renderItem: () => null,
            getFixedItemSize: () => 56,
          }),
        )),
    );
    const [anchor] = tree.root.findAll(
      ({ type, props }) =>
        String(type) === "view" &&
        props["style"]?.position === "absolute" &&
        props["style"][horizontal ? "height" : "width"] === 0,
    );
    const { left, top, width, height, transform } = anchor!.props["style"];
    // `View.getHitRect`, which React Native reads around each batch: the laid-out place, times the
    // density, and a transform only while attached.
    assert.equal(horizontal ? left : top, 0);
    assert.equal(transform, undefined);
    // React Native takes the first view that ends past the scroll, so this one always does.
    assert.equal(horizontal ? width : height, 1e7);
    act(() => tree.unmount());
  });
}

test("a row of cards follows its cards' height, taller and shorter, once its sizes are forgotten", () => {
  // Home's rows give no height: the list takes its tallest card's. It took the first one's for
  // good, so larger text cut the cards' last line off (#2755).
  const list = createRef<LegendListRef>();
  let tree!: ReactTestRenderer;
  const scrollView = () => tree.root.find(({ type }) => String(type) === "scroll");
  /** Lays the cards out at [card], then the list at the height its style gives it. */
  const layOut = (card: number) => {
    laidOut.row = card;
    act(() => list.current?.clearCaches());
    const { height } = Object.assign(
      {},
      ...[scrollView().props["style"]].flat(9).filter(Boolean),
    ) as { height?: number };
    laidOut.list = height ?? laidOut.list;
    act(() =>
      scrollView().props["onLayout"]({
        nativeEvent: { layout: { x: 0, y: 0, width: 400, height: laidOut.list } },
      }),
    );
    return height;
  };
  Object.assign(laidOut, { list: 0, row: 214 });
  try {
    act(
      () =>
        void (tree = create(
          createElement(LegendList<string>, {
            ref: list,
            data: ["one", "two", "three"],
            horizontal: true,
            keyExtractor: (card) => card,
            renderItem: () => null,
            estimatedItemSize: 152,
            estimatedListSize: { width: 400, height: 152 },
          }),
        )),
    );
    assert.equal(layOut(214), 214);
    assert.equal(layOut(236), 236, "larger text");
    assert.equal(layOut(214), 214, "and back");
  } finally {
    Object.assign(laidOut, { list: 800, row: 800 });
    act(() => tree.unmount());
  }
});

for (const horizontal of [true, false]) {
  const way = horizontal ? "a row of cards" : "a list";
  test(`${way} hidden behind another tab keeps its items' sizes, and takes their new ones`, () => {
    // Android measures a list in a hidden tab as 0x0: Home's cards fell to no height, and every
    // list lost its rows' length (#2755).
    const list = createRef<LegendListRef>();
    let tree!: ReactTestRenderer;
    const views = () => tree.root.findAll(({ type }) => String(type) === "view");
    /** How long the first item is, and how tall the list draws itself for its items. */
    const sizes = (item = "one") => {
      const [scroll] = tree.root.findAll(({ type }) => String(type) === "scroll");
      const { height } = Object.assign({}, ...[scroll!.props["style"]].flat(9).filter(Boolean));
      return [list.current!.getState().sizes.get(item), horizontal ? height : undefined];
    };
    /** Android tells each mounted item's new size once its tab shows. */
    const show = () => {
      laidOut.hidden = false;
      const layout = { x: 0, y: 0, width: laidOut.rowWidth, height: laidOut.row };
      act(() => {
        for (const { props } of views()) props["onLayout"]?.({ nativeEvent: { layout } });
      });
    };
    const drawn = (data: readonly string[]) =>
      createElement(LegendList<string>, {
        ref: list,
        data,
        horizontal,
        keyExtractor: (item) => item,
        renderItem: () => null,
        recycleItems: true,
        estimatedItemSize: 90,
        estimatedListSize: { width: 400, height: 800 },
      });
    const forget = () => act(() => list.current!.clearCaches());
    Object.assign(laidOut, { list: horizontal ? 0 : 800, row: 214, rowWidth: 152 });
    try {
      act(() => void (tree = create(drawn(["one", "two", "three"]))));
      const before = horizontal ? [152, 214] : [214, undefined];
      assert.deepEqual(sizes(), before);

      laidOut.hidden = true;
      forget();
      assert.deepEqual(sizes(), before, "hidden");
      // Android tells no size that is the one it last told, so the kept ones must be right.
      act(() => tree.update(drawn(["four", "two", "three"])));
      assert.deepEqual(sizes("four"), before, "another item in the same place");
      act(() => tree.update(drawn(["one", "two", "three"])));

      forget();
      Object.assign(laidOut, { row: 236, rowWidth: 160 });
      show();
      assert.deepEqual(sizes(), horizontal ? [160, 236] : [236, undefined], "shown at a new size");
    } finally {
      Object.assign(laidOut, { list: 800, row: 800, rowWidth: 400, hidden: false });
      act(() => tree.unmount());
    }
  });
}

for (const { name, larger } of [
  { name: "text", larger: { fontScale: 1.3, width: 400 } },
  { name: "display", larger: { fontScale: 1, width: 360 } },
]) {
  /** A playlist 40 rows down, [into] dp past the top of the row, whose head grows with the size. */
  const playlist = async (into: number) => {
    const usual = { fontScale: 1, width: 400 };
    const isLarger = () => phone.fontScale !== 1 || phone.width !== 400;
    const row = () => (isLarger() ? 70 : 56);
    const head = () => (isLarger() ? 315 : 300);
    let data = Array.from({ length: 200 }, (_, index) => `song ${index}`);
    let tree!: ReactTestRenderer;
    function Page() {
      return createElement(LegendList<string>, {
        ref: useLegendListRef(),
        data,
        keyExtractor: (song) => song,
        renderItem: () => null,
        getFixedItemSize: row,
        recycleItems: true,
        ListHeaderComponent: createElement("head"),
      });
    }
    /** Android tells the head's height only after the size is drawn, so after the list scrolled. */
    const tellHead = (height = head()) => {
      const [view] = tree.root.findAll(
        ({ type, props, children }) =>
          String(type) === "view" &&
          props["onLayout"] !== undefined &&
          children.some((child) => typeof child !== "string" && String(child.type) === "head"),
      );
      const layout = { x: 0, y: 0, width: phone.width, height };
      act(() => view!.props["onLayout"]({ nativeEvent: { layout } }));
    };
    const tellScroll = async (y = phone.scroll) => {
      phone.scroll = y;
      const nativeEvent = {
        contentOffset: { x: 0, y },
        contentSize: { width: phone.width, height: head() + row() * data.length },
      };
      act(() =>
        tree.root.find(({ type }) => String(type) === "scroll").props["onScroll"]({ nativeEvent }),
      );
      // The list ends its own scroll a frame later, and finds its first row again.
      await act(() => new Promise<void>((done) => setTimeout(done, 20)));
    };
    Object.assign(phone, usual);
    act(() => void (tree = create(createElement(Page))));
    tellHead();
    await tellScroll(300 + 40 * 56 + into);
    /** Draws the songs [change] makes of those shown. */
    const show = (change: (songs: string[]) => string[]) => {
      data = change(data);
      act(() => tree.update(createElement(Page)));
    };
    return {
      show,
      tellHead,
      tellScroll,
      /** The first row in sight, and how far past its top the list is. */
      place: () => {
        const past = phone.scroll - head();
        return { row: Math.floor(past / row()), into: past % row() };
      },
      /** [beforeHead] runs once the list has scrolled and before the head's height is told. */
      resize: async (size: "larger" | "usual", beforeHead?: () => void) => {
        Object.assign(phone, size === "larger" ? larger : usual);
        act(() => tree.update(createElement(Page)));
        beforeHead?.();
        tellHead();
        await tellScroll();
      },
      close: () => act(() => tree.unmount()),
    };
  };

  for (const [from, into] of [
    ["a row's edge", 0],
    ["the middle of a row", 28],
  ] as const)
    test(`a playlist stays in place from ${from} through five ${name} sizes there and back`, async () => {
      const page = await playlist(into);
      try {
        for (let trip = 1; trip <= 5; trip++) {
          await page.resize("larger");
          assert.equal(page.place().row, 40, `the first row at the larger size, trip ${trip}`);
          await page.resize("usual");
          const { row, into: past } = page.place();
          assert.equal(row, 40, `the first row, trip ${trip}`);
          assert.ok(Math.abs(past - into) < 1, `${past} dp past its top, trip ${trip}`);
        }
      } finally {
        page.close();
      }
    });

  test(`a list scrolled since its new ${name} size stays there when its head changes`, async () => {
    const page = await playlist(0);
    try {
      await page.resize("larger");
      await page.tellScroll(5_000);
      page.tellHead(260);
      assert.equal(phone.scroll, 5_000);
    } finally {
      page.close();
    }
  });

  test(`a list whose rows changed since its new ${name} size stays there when its head changes`, async () => {
    const page = await playlist(0);
    try {
      await page.resize("larger");
      const { scroll } = phone;
      page.show((songs) => songs.filter((_, index) => index % 2 === 0));
      page.tellHead(115);
      assert.equal(phone.scroll, scroll);
    } finally {
      page.close();
    }
  });

  test(`a list given the same rows a few at a time at a new ${name} size keeps its place`, async () => {
    const page = await playlist(28);
    try {
      await page.resize("larger", () => {
        let all: string[] = [];
        page.show((songs) => (all = songs).slice(0, 60));
        page.show(() => [...all]);
      });
      assert.deepEqual(page.place().row, 40);
      assert.ok(Math.abs(page.place().into - 35) < 1, `${page.place().into} dp past its top`);
    } finally {
      page.close();
    }
  });
}
