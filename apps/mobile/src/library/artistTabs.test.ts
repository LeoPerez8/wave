import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./ArtistTabs.tsx");
const [{ ArtistTabBar }] = await loadWithStubs<[typeof import("./ArtistTabs.tsx")]>([url], {
  ...stubImports([url], /^react$/, {
    "react-native": {
      View: '"view"',
      ScrollView: '"scroll-view"',
    },
    "@/catalog/grid": { CELL: "8", grid: "({ margin: 16 })" },
    "@/components/Text": {
      Text: "({ children, ...props }) => ({ type: 'text', props: { ...props, children } })",
    },
    "@/components/TextButton": {
      TextButton: "({ children, ...props }) => ({ type: 'button', props: { ...props, children } })",
    },
    "@/localisation/localisation": {
      useLocalisation:
        "() => ({ strings: { library: { artistTabs: 'Artist sections', artistHome: 'Home', discography: 'Discography' } } })",
    },
  }),
  "@/components/Text": stubModule(`
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export const Text = props => createElement("text", props, props.children);
  `),
  "@/components/TextButton": stubModule(`
    import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
    export const TextButton = ({ children, ...props }) => createElement("button", props, children);
  `),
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
    assert.match(selected?.props.className ?? "", /border-b-2/);
    assert.match(selected?.props.className ?? "", /border-accent/);
    assert.equal(inactive?.props.className, "");
    const label = selected?.findByType("text");
    assert.equal(label?.props.className, "px-2 py-2");
    assert.doesNotMatch(label?.props.className ?? "", /rounded-full|bg-fill/);
  } finally {
    await act(() => tree.unmount());
  }
});
