import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./ArtistTabs.tsx");
const [{ ArtistTabBar, PinnedArtistTabBar, ReleaseKindPills }, held] = await loadWithStubs<
  [typeof import("./ArtistTabs.tsx"), typeof import("../motion/heldTouchState.ts")]
>([url, import.meta.resolve("../motion/heldTouchState.ts")], {
  ...nativeStubs(),
  ...stubImports([url], /^(react|react-native|@wave\/core|@\/components\/UnderlinedTabs)$/, {
    "@/components/FilterPill": { FilterPill: '"pill"', FILTER_PILL_SLOP: "8" },
    "@/catalog/grid": { CELL: "8", grid: "({ margin: 16 })" },
    "@/components/TextButton": { TextButton: '"button"' },
    "@/localisation/localisation": {
      useLocalisation:
        "() => ({ strings: { library: { artistTabs: 'Artist sections', artistHome: 'Home', discography: 'Discography', allReleases: 'All', albums: 'Albums' } } })",
    },
    "react-native-reanimated": {
      useReducedMotion: "() => false",
      Easing: "({out: value => value, cubic: 'cubic'})",
      interpolateColor: "(value, _, colors) => value >= 1 ? colors[1] : colors[0]",
      useAnimatedStyle:
        "read => { globalThis.__artistTabWorklet = true; try { return read(); } finally { globalThis.__artistTabWorklet = false; } }",
      useSharedValue: "initial => ({get: () => initial, set: () => {}})",
      withTiming: "value => value",
    },
  }),
  "react-native": stubModule(`
    export const View = "view", ScrollView = "scroll-view", Animated = { ScrollView }, StyleSheet = {};
    export const useWindowDimensions = () => ({ width: 400 });
  `),
  "react-native-reanimated": stubModule(`
    export const useDerivedValue = read => ({ get: read });
    import { useState } from ${JSON.stringify(import.meta.resolve("react"))};
    export const Easing = { out: value => value, cubic: "cubic", exp: value => value };
    export const interpolateColor = (value, _, colors) => value >= 1 ? colors[1] : colors[0];
    export const useAnimatedReaction = () => {};
    export const useAnimatedStyle = read => { globalThis.__artistTabWorklet = true; try { return read(); } finally { globalThis.__artistTabWorklet = false; } };
    export const useReducedMotion = () => false;
    export const useSharedValue = initial => useState(() => { let value = initial; return { get: () => value, set: next => { value = next; } }; })[0];
    export const withTiming = value => value;
    export default { View: "animated-view" };
  `),
  "@/motion/motionDuration": stubModule(`
    export const useReducedMotion = () => false;
    export const layoutDuration = value => value;
    export const motionDuration = value => {
      if (globalThis.__artistTabWorklet) throw new Error("JS duration helper ran on UI runtime");
      return value;
    };
    export const timingConfig = duration => ({ duration });
  `),
  "@/motion/Press": stubModule('export const Press = "press";'),
  "@/components/Text": stubModule('export const Text = "text";'),
});

test("artist sections mark the selected primary tab with an underline, not a pill", async () => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement(ArtistTabBar, {
        tabs: [
          { tab: "popular", label: "artistHome" },
          { tab: "discography", label: "discography" },
        ],
        current: "popular",
        onChange: () => {},
      }),
    );
  });
  try {
    const [selected, inactive] = tree.root.findAllByType("press" as never);
    await act(() => {
      selected!.props.onLayout({ nativeEvent: { layout: { x: 0, width: 64 } } });
      inactive!.props.onLayout({ nativeEvent: { layout: { x: 64, width: 80 } } });
      selected!.findByType("view" as never).props.onLayout({
        nativeEvent: { layout: { x: 0, width: 40 } },
      });
      inactive!.findByType("view" as never).props.onLayout({
        nativeEvent: { layout: { x: 0, width: 60 } },
      });
    });
    assert.equal(selected?.props.accessibilityState.selected, true);
    assert.equal(inactive?.props.accessibilityState.selected, false);
    assert.equal(selected?.props.accessibilitySelected, true);
    assert.equal(inactive?.props.accessibilitySelected, false);
    assert.equal(selected?.props.style.minHeight, 48);
    assert.equal(selected?.props.style.minWidth, 48);
    assert.equal(selected?.props.style.paddingLeft, 0);
    assert.equal(inactive?.props.style.minWidth, 48);
    const label = selected!.findByType("text");
    assert.equal(label.props.tone, "none");
    assert.equal(label.props.animated, true);
    assert.equal(inactive!.findByType("text").props.tone, "none");
    assert.equal(inactive!.findByType("text").props.animated, true);
    assert.equal(label.props.variant, "subheadline");
    assert.equal(label.props.weight, 500);
    const marker = tree.root.findAllByProps({ pointerEvents: "none" }).at(-1)!;
    const markerStyle = Object.assign({}, ...[marker.props.style].flat(Infinity).filter(Boolean));
    assert.equal(markerStyle.bottom, 8);
    assert.equal(markerStyle.height, 3);
    assert.equal(markerStyle.borderRadius, 1.5);
    assert.equal(tree.root.findByProps({ accessibilityRole: "tablist" }).props.horizontal, true);
    const strip = tree.root.findByType("scroll-view" as never);
    assert.equal(selected!.props.style.paddingRight + inactive!.props.style.paddingLeft, 24);
    assert.ok(!selected!.props.style.flexGrow);
    const point = { x: 10, y: 10 };
    await act(() => held.holdTouch(point));
    assert.equal(strip.props.scrollEnabled, false);
    await act(() => held.releaseHeldTouch(point));
    assert.equal(strip.props.scrollEnabled, true);
  } finally {
    await act(() => tree.unmount());
    held.cancelHeldTouch();
  }
});

test("pinned artist tabs build their fade timing without a JS duration call on the UI runtime", async () => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement(PinnedArtistTabBar, {
        scroll: { get: () => 100 } as never,
        barTop: 0,
        headerHeight: 52,
        tabs: [{ tab: "popular", label: "artistHome" }],
        current: "popular",
        onChange: () => {},
      }),
    );
  });
  await act(() => tree.unmount());
});

test("a page swipe reveals the selected artist tab in a narrow strip", async () => {
  const offsets: number[] = [];
  const page = (current: "popular" | "discography") =>
    createElement(ArtistTabBar, {
      tabs: [
        { tab: "popular", label: "artistHome" },
        { tab: "discography", label: "discography" },
      ],
      current,
      onChange: () => {},
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(page("popular"), {
      createNodeMock: () => ({ scrollTo: ({ x }: { x: number }) => offsets.push(x) }),
    });
  });
  try {
    const strip = tree.root.findByType("scroll-view" as never);
    const [first, last] = strip.findAllByType("press" as never);
    const layout = (x: number, width: number) => ({ nativeEvent: { layout: { x, width } } });
    await act(() => {
      strip.props.onLayout(layout(0, 160));
      strip.props.onContentSizeChange(224);
      first!.props.onLayout(layout(0, 92));
      last!.props.onLayout(layout(92, 132));
      first!.findByType("view" as never).props.onLayout(layout(0, 60));
      last!.findByType("view" as never).props.onLayout(layout(0, 100));
    });
    assert.equal(offsets.at(-1), 0);
    await act(() => tree.update(page("discography")));
    assert.equal(offsets.at(-1), 62);
    await act(() => tree.update(page("popular")));
    assert.equal(offsets.at(-1), 0);
  } finally {
    await act(() => tree.unmount());
  }
});

test("Discography filters by release kind and keeps the active pill selected", async () => {
  let tree!: ReactTestRenderer;
  let next = "";
  await act(() => {
    tree = create(
      createElement(ReleaseKindPills, {
        kinds: [
          { kind: "all", label: "allReleases" },
          { kind: "albums", label: "albums" },
        ],
        current: "all",
        onChange: (kind) => {
          next = kind;
        },
      }),
    );
  });
  try {
    const pills = tree.root.findAllByType("pill" as never);
    assert.deepEqual(
      pills.map((pill) => [pill.props.label, pill.props.selected, pill.props.appearance]),
      [
        ["All", true, "discography"],
        ["Albums", false, "discography"],
      ],
    );
    pills[1]!.props.onPress();
    assert.equal(next, "albums");
  } finally {
    await act(() => tree.unmount());
  }
});

test("Discography smoothly reveals the selected release kind when it changes offscreen", async () => {
  const moves: { x: number; animated: boolean }[] = [];
  const strip = {
    scrollLeft: 0,
    getBoundingClientRect: () => ({ left: 0, right: 120 }),
    scrollTo: (move: { x: number; animated: boolean }) => moves.push(move),
  };
  const treeFor = (current: "all" | "albums") =>
    createElement(ReleaseKindPills, {
      kinds: [
        { kind: "all", label: "allReleases" },
        { kind: "albums", label: "albums" },
      ],
      current,
      onChange: () => {},
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(treeFor("all"), {
      createNodeMock: ({ type, props }) => {
        if (type === "scroll-view") return strip;
        const label = (props as { children?: { props?: { label?: string } } }).children?.props
          ?.label;
        return label === "Albums"
          ? { getBoundingClientRect: () => ({ left: 170, right: 250 }) }
          : { getBoundingClientRect: () => ({ left: 16, right: 80 }) };
      },
    });
  });
  try {
    assert.deepEqual(moves, []);
    await act(() => tree.update(treeFor("albums")));
    assert.deepEqual(moves, [{ x: 130, animated: true }]);
  } finally {
    await act(() => tree.unmount());
  }
});
