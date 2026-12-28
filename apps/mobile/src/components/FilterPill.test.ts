import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./FilterPill.tsx");
const [{ FilterPill }] = await loadWithStubs<[typeof import("./FilterPill.tsx")]>([url], {
  ...stubImports([url], /^react$/, {
    "react-native": { View: '"view"' },
    "@wave/core": { ICON: "({ small: { size: 16, stroke: 1.5 } })" },
    "@/catalog/grid": { CELL: "8" },
    "@/theme/useThemeColor": { useThemeColor: 'name => name === "accent" ? "accent-ink" : name' },
  }),
  "@/components/Text": stubModule(`
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export const Text = props => createElement("text", props, props.children);
  `),
  "@/components/TextButton": stubModule(`
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export const TextButton = ({ children, ...props }) => createElement("button", props,
      typeof children === "function" ? children(props.tone === "secondary" ? "foreground" : "on-accent") : children);
  `),
  "@tabler/icons-react-native/IconCheck": stubModule(
    `import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
     export default props => createElement("check", props);`,
  ),
});

const inspect = async (appearance?: "search") => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement(FilterPill, {
        label: "Artists",
        selected: true,
        onPress: () => {},
        ...(appearance === undefined ? {} : { appearance }),
      }),
    );
  });
  const button = tree.root.findByType("button");
  const check = tree.root.findAll((node) => (node.type as unknown) === "check")[0];
  const details = { tone: button.props.tone, checkColor: check?.props.color };
  await act(() => tree.unmount());
  return details;
};

test("filter pills keep their accent choice by default and Search opts into neutral fill", async () => {
  assert.deepEqual(await inspect(), { tone: "primary", checkColor: "on-accent" });
  assert.deepEqual(await inspect("search"), { tone: "secondary", checkColor: "accent-ink" });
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
