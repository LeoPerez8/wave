import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { SEARCH_FILTERS, toggleSearchFilter, type SearchFilter } from "@wave/core";

import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./FilterPill.tsx");
const [{ FilterPill }] = await loadWithStubs<[typeof import("./FilterPill.tsx")]>([url], {
  ...stubImports([url], /^(react|@wave\/core|@\/components\/TextButton)$/, {
    "@/catalog/grid": { CELL: "8" },
    "@/theme/useThemeColor": { useThemeColor: "name => name" },
  }),
  "react-native": stubModule(`
    export const View = "view";
    export const StyleSheet = { flatten: style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean)) };
  `),
  "react-native-reanimated": stubModule(`
    import { createElement, useState } from ${JSON.stringify(import.meta.resolve("react"))};
    export const Easing = { out: value => value, cubic: "cubic" };
    export const interpolateColor = (value, _, colors) => value >= 1 ? colors[1] : colors[0];
    export const useAnimatedStyle = style => style();
    export const useSharedValue = initial => useState(() => { let value = initial; return { get: () => value, set: next => { value = next; } }; })[0];
    export const withTiming = value => value;
    const Animated = { View: props => createElement("animatedView", props, props.children) };
    export default Animated;
  `),
  "@/motion/motionDuration": stubModule(`
    export const useReducedMotion = () => false;
    export const motionDuration = value => value;
    export const timingConfig = duration => ({ duration });
  `),
  "@/motion/MotionSwap": stubModule(
    "export const MotionSwap = ({ children }) => children, MotionTint = () => null;",
  ),
  "@/components/Text": stubModule(`
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export const Text = props => createElement("text", props, props.children);
  `),
  "@tabler/icons-react-native/IconCheck": stubModule('export default "check";'),
  "@/motion/Press": stubModule('export const Press = "button";'),
  "./Text": stubModule('export const PlainText = "text";'),
});

const inspect = async (appearance?: "search" | "discography", selected = true) => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement(FilterPill, {
        label: "Artists",
        selected,
        onPress: () => {},
        ...(appearance === undefined ? {} : { appearance }),
      }),
    );
  });
  const button = tree.root.findByType("button");
  const check = tree.root.findAll((node) => (node.type as unknown) === "check")[0];
  const checkWrap = tree.root.findAllByType("animatedView" as never)[0];
  const checkStyle = Object.assign({}, ...[checkWrap?.props.style].flat(Infinity).filter(Boolean));
  const labelStyle = Object.assign(
    {},
    ...[tree.root.findByType("text").props.style].flat(Infinity).filter(Boolean),
  );
  const style = Object.assign({}, ...button.props.style.flat(Infinity));
  const details = {
    background: style.backgroundColor,
    ink: labelStyle.color,
    check: check?.props.color,
    checkWidth: checkStyle.width,
    selected: button.props.accessibilityState.selected,
  };
  await act(() => tree.unmount());
  return details;
};

test("filter pills keep their accent choice by default and Search opts into neutral fill", async () => {
  assert.deepEqual(await inspect(), {
    background: "accent",
    ink: "on-accent",
    check: "on-accent",
    checkWidth: 24,
    selected: true,
  });
  assert.deepEqual(await inspect("search"), {
    background: "separator",
    ink: "foreground",
    check: "accent",
    checkWidth: 24,
    selected: true,
  });
  assert.deepEqual(await inspect("search", false), {
    background: "fill",
    ink: "secondary",
    check: "accent",
    checkWidth: 0,
    selected: false,
  });
});

test("Discography shows its single choice in neutral ink without a check", async () => {
  assert.deepEqual(await inspect("discography"), {
    background: "separator",
    ink: "foreground",
    check: undefined,
    checkWidth: undefined,
    selected: true,
  });
  assert.deepEqual(await inspect("discography", false), {
    background: "fill",
    ink: "secondary",
    check: undefined,
    checkWidth: undefined,
    selected: false,
  });
});

const loadSearch = async () => {
  const searchUrl = import.meta.resolve("../search/SearchFilterPills.tsx");
  const [{ SearchFilterPills }] = await loadWithStubs<
    [typeof import("../search/SearchFilterPills.tsx")]
  >([searchUrl], {
    ...stubImports([searchUrl], /^react$/, {
      "react-native": { ScrollView: '"scroll"', View: '"view"' },
      "@/catalog/grid": { CELL: "8", grid: "({ margin: 16 })" },
      "@/components/FilterPill": { FILTER_PILL_SLOP: "4", FILTER_PILL_CHECK_WIDTH: "24" },
      "@/localisation/localisation": {
        useLocalisation:
          '() => ({ strings: { playbackText: { songs: "Songs", coversAndRemixes: "Covers", albums: "Albums", artists: "Artists", lyricsSearchSection: "Lyrics", searchFilters: "Search filters" } } })',
      },
    }),
    "@/components/FilterPill": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const FILTER_PILL_SLOP = 4;
      export const FILTER_PILL_CHECK_WIDTH = 24;
      export const FilterPill = props => createElement("pill", props);
    `),
  });
  return SearchFilterPills;
};

test("SearchFilterPills opts each Search filter into the neutral appearance", async () => {
  const SearchFilterPills = await loadSearch();
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement(SearchFilterPills, {
        pills: ["artists"],
        on: ["artists"],
        onToggle: () => {},
      }),
    );
  });
  try {
    const pill = tree.root.findAll((node) => (node.type as unknown) === "pill")[0];
    assert.equal(pill?.props.appearance, "search");
  } finally {
    await act(() => tree.unmount());
  }
});

// Native bounds after the check has been added, in scroll content coordinates.
const afterToggle = async ({
  width,
  start,
  songs,
  artists,
  on = ["songs"],
  toggle = "artists",
}: {
  width: number;
  start: number;
  songs: readonly [number, number];
  artists: readonly [number, number];
  on?: SearchFilter[];
  toggle?: SearchFilter;
}) => {
  const SearchFilterPills = await loadSearch();
  let offset = start;
  const strip = {
    getBoundingClientRect: () => ({ left: 0, right: width, width }),
    get scrollLeft() {
      return offset;
    },
    scrollTo: ({ x }: { x: number }) => {
      offset = x;
    },
  };
  const row = (selected: SearchFilter[]) =>
    createElement(SearchFilterPills, {
      pills: SEARCH_FILTERS,
      on: selected,
      onToggle: () => {},
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(row(on), {
      createNodeMock: ({ type, props }) => {
        if (type === "scroll") return strip;
        const { children } = props as { children: { props: { label: string } } };
        const [left, right] = children.props.label === "Songs" ? songs : artists;
        return { getBoundingClientRect: () => ({ left: left - offset, right: right - offset }) };
      },
    });
  });
  try {
    await act(() => tree.update(row(toggleSearchFilter(on, toggle))));
    return offset;
  } finally {
    await act(() => tree.unmount());
  }
};

test("checking Artists reveals its expanded right edge with the least scroll", async () => {
  assert.equal(
    await afterToggle({ width: 360, start: 18, songs: [24, 116], artists: [313.6, 377.6] }),
    42,
  );
});

test("when both checks fit, bring Songs back into view alongside Artists", async () => {
  assert.equal(
    await afterToggle({ width: 360, start: 60, songs: [24, 112], artists: [294, 354] }),
    24,
  );
});

test("at 320 with large labels, reveal the new check on either side of the strip", async () => {
  const large = { width: 320, songs: [24, 152], artists: [460, 558] } as const;
  assert.equal(await afterToggle({ ...large, start: 240 }), 262);
  assert.equal(await afterToggle({ ...large, start: 100, on: ["artists"], toggle: "songs" }), 24);
});

test("leave manual scrolling alone when the checks fit in view or one is removed", async () => {
  const pair = { width: 360, songs: [24, 112], artists: [294, 378] } as const;
  assert.equal(await afterToggle({ ...pair, start: 20 }), 42);
  assert.equal(await afterToggle({ ...pair, start: 100, on: ["songs", "artists"] }), 100);
});
