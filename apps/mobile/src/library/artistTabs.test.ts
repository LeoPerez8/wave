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
  ...stubImports([url], /^(react|react-native|@wave\/core|@\/components\/SegmentedControl)$/, {
    "@/components/FilterPill": { FilterPill: '"pill"', FILTER_PILL_SLOP: "8" },
    "@/catalog/grid": { CELL: "8", grid: "({ margin: 16 })" },
    "@/components/TextButton": { TextButton: '"button"' },
    "@/localisation/localisation": {
      useLocalisation:
        "() => ({ strings: { library: { artistTabs: 'Artist sections', artistHome: 'Home', discography: 'Discography', allReleases: 'All', albums: 'Albums' } } })",
    },
  }),
  "react-native": stubModule(`
    export const View = "view", ScrollView = "scroll-view", Animated = { ScrollView };
    export const useWindowDimensions = () => ({ width: 400 });
  `),
  "@/motion/Press": stubModule('export const Press = "press";'),
  "./Text": stubModule('export const Text = "text";'),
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
    const [selected, inactive] = tree.root.findAll((node) => node.type === "button");
    assert.equal(selected?.props.accessibilityState.selected, true);
    assert.equal(inactive?.props.accessibilityState.selected, false);
    assert.equal(selected?.props.style.minHeight, 48);
    const label = selected!.findByType("text");
    assert.equal(label.props.tone, "foreground");
    assert.equal(inactive!.findByType("text").props.tone, "secondary");
    assert.equal(label.parent!.props.style.alignSelf, "center");
    assert.match(label.parent!.props.className, /border-b-2 border-accent/);
    assert.doesNotMatch(selected!.props.className ?? "", /border-accent|bg-fill/);
    assert.equal(tree.root.findByProps({ accessibilityRole: "tablist" }).props.horizontal, true);
    const strip = tree.root.findByType("scroll-view" as never);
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
