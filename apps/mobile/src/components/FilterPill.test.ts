import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./FilterPill.tsx");
const [{ FilterPill }] = await loadWithStubs<[typeof import("./FilterPill.tsx")]>([url], {
  ...stubImports([url], /^(react|@wave\/core|@\/components\/TextButton)$/, {
    "react-native": { View: '"view"' },
    "@/catalog/grid": { CELL: "8" },
    "@/theme/useThemeColor": { useThemeColor: "name => name" },
  }),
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
  const style = Object.assign({}, ...button.props.style.flat(Infinity));
  const details = {
    background: style.backgroundColor,
    ink: tree.root.findByType("text").props.style.color,
    check: check?.props.color,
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
    selected: true,
  });
  assert.deepEqual(await inspect("search"), {
    background: "separator",
    ink: "foreground",
    check: "accent",
    selected: true,
  });
  assert.deepEqual(await inspect("search", false), {
    background: "fill",
    ink: "secondary",
    check: undefined,
    selected: false,
  });
});

test("Discography shows its single choice in neutral ink without a check", async () => {
  assert.deepEqual(await inspect("discography"), {
    background: "separator",
    ink: "foreground",
    check: undefined,
    selected: true,
  });
  assert.deepEqual(await inspect("discography", false), {
    background: "fill",
    ink: "secondary",
    check: undefined,
    selected: false,
  });
});

test("SearchFilterPills opts each Search filter into the neutral appearance", async () => {
  const searchUrl = import.meta.resolve("../search/SearchFilterPills.tsx");
  const [{ SearchFilterPills }] = await loadWithStubs<
    [typeof import("../search/SearchFilterPills.tsx")]
  >([searchUrl], {
    ...stubImports([searchUrl], /^react$/, {
      "react-native": { ScrollView: '"scroll"' },
      "@/catalog/grid": { CELL: "8", grid: "({ margin: 16 })" },
      "@/components/FilterPill": { FILTER_PILL_SLOP: "4" },
      "@/localisation/localisation": {
        useLocalisation:
          '() => ({ strings: { playbackText: { songs: "Songs", coversAndRemixes: "Covers", albums: "Albums", artists: "Artists", lyricsSearchSection: "Lyrics", searchFilters: "Search filters" } } })',
      },
    }),
    "@/components/FilterPill": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const FILTER_PILL_SLOP = 4;
      export const FilterPill = props => createElement("pill", props);
    `),
  });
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
