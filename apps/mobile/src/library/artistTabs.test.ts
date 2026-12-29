import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./ArtistTabs.tsx");
const [{ ArtistTabBar, ReleaseKindPills }, held] = await loadWithStubs<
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
  }),
  "react-native": stubModule(`
    export const findNodeHandle = () => null;
    export const View = "view", ScrollView = "scroll-view", Animated = { ScrollView };
    export const useWindowDimensions = () => ({ width: 400 });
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
    assert.equal(selected?.props.accessibilityState.selected, true);
    assert.equal(inactive?.props.accessibilityState.selected, false);
    assert.equal(selected?.props.style.minHeight, 48);
    assert.equal(selected?.props.style.minWidth, 48);
    assert.equal(selected?.props.style.paddingLeft, 0);
    assert.equal(inactive?.props.style.minWidth, 48);
    const label = selected!.findByType("text");
    assert.equal(label.props.tone, "foreground");
    assert.equal(inactive!.findByType("text").props.tone, "secondary");
    assert.equal(label.props.variant, "subheadline");
    assert.equal(label.props.weight, 500);
    const marker = selected!.findByProps({ pointerEvents: "none" });
    assert.equal(marker.parent!.props.style.flexGrow, 1);
    assert.equal(marker.props.style.bottom, 8);
    assert.equal(marker.props.style.height, 3);
    assert.equal(marker.props.style.borderRadius, 1.5);
    assert.equal(inactive!.findAllByProps({ pointerEvents: "none" }).length, 0);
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
    strip.props.onLayout(layout(0, 160));
    strip.props.onContentSizeChange(224);
    first!.props.onLayout(layout(0, 92));
    last!.props.onLayout(layout(92, 132));
    assert.equal(offsets.at(-1), 0);
    await act(() => tree.update(page("discography")));
    assert.equal(offsets.at(-1), 64);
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
