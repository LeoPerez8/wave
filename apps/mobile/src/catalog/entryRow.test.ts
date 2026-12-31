import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The Library tab's entry rows are 48 dp (#2367), the native column's too
// (`grid.libraryEntry`); larger text still grows them past it.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ EntryRow }] = await loadWithStubs<[typeof import("./EntryRow.tsx")]>(
  [import.meta.resolve("./EntryRow.tsx")],
  {
    ...nativeStubs(),
    "@/localisation/localisation": stubModule(
      "export const useLocalisation = () => ({ language: 'en' });",
    ),
    "@tabler/icons-react-native/IconCheck": stubModule("export default 'check';"),
    "react-native": stubModule(
      "export const View = 'view', useWindowDimensions = () => ({ width: 400, height: 800 });",
    ),
    "@/components/Text": stubModule("export const Text = 'text';"),
    "./cards/CardParts": stubModule("export const ChangedDot = 'dot';"),
    "@/motion/Press": stubModule("export const Press = 'press';"),
    "@/theme/useThemeColor": stubModule("export const useThemeColor = () => 'accent';"),
    "./EntryLine": stubModule("export const EntryLine = 'line';"),
    "./LibraryEntryIcon": stubModule('export const LibraryEntryIcon="library-entry-icon";'),
    "./Hairline": stubModule("export const Hairline = 'hairline';"),
  },
);

test("a Library entry row is at least 48 dp tall", async () => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(EntryRow, { label: "Albums", count: 1477, onPress: () => {} }));
  });
  try {
    const rows = tree.root.findAll(
      (node) => (node.type as unknown) === "view" && node.props.style?.minHeight !== undefined,
    );
    assert.deepEqual(
      rows.map((row) => row.props.style.minHeight),
      [48],
    );
  } finally {
    await act(() => tree.unmount());
  }
});
