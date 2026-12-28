import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useState, type ComponentProps } from "react";
import { act, create } from "react-test-renderer";

import { iconStubs, loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./DisclosureSection.tsx");
const [{ DisclosureSection }] = await loadWithStubs<[typeof import("./DisclosureSection.tsx")]>(
  [url],
  {
    ...nativeStubs(),
    ...stubImports([url], /^react$/, {
      "react-native": { View: `({ children }) => children` },
      "@/components/SettingsRow": {
        SettingsRow: `({ label, line, value }) => [label, line, value].filter(Boolean).join(" ")`,
      },
      "@/catalog/Hairline": { Hairline: `() => null` },
      "@/theme/useThemeColor": { useThemeColor: `() => "secondary"` },
      "@/motion/Press": {
        Press: `"button"`,
      },
    }),
    ...iconStubs({ IconChevronDown: "IconChevronDown", IconChevronUp: "IconChevronUp" }),
  },
);

test("a disclosure starts closed and opens its details from the row", async () => {
  function Harness() {
    const [expanded, setExpanded] = useState(false);
    return createElement(
      DisclosureSection,
      {
        title: "Spotify",
        detail: "Import playlists",
        value: "Connected",
        expanded,
        onToggle: () => setExpanded((open) => !open),
      } as ComponentProps<typeof DisclosureSection>,
      createElement("details-content", null, "Account actions"),
    );
  }

  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(createElement(Harness));
  });
  assert.equal(tree.root.findAllByType("details-content" as never).length, 0);
  const row = tree.root.findByType("button" as never);
  assert.equal(row.props.accessibilityState.expanded, false);
  await act(async () => row.props.onPress());
  assert.equal(tree.root.findAllByType("details-content" as never).length, 1);
  assert.equal(tree.root.findByType("button" as never).props.accessibilityState.expanded, true);
  await act(async () => tree.unmount());
});
