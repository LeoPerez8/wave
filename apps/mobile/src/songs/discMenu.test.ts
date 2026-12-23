import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";

// A disc head's menu does nothing while selecting, so its button isn't there then (#2640).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./SongList.tsx");
const [{ SongList }] = await loadWithStubs<[typeof import("./SongList.tsx")]>([url], {
  ...nativeStubs(),
  ...stubImports(
    [url],
    /^react$|^@wave\/|^\.\/rowChecks$|^\.\/rowInset$|^@\/selection\/selectToHere$/,
    {
      "react-native": {
        View: '"view"',
        useWindowDimensions: "() => ({ height: 800, fontScale: 1 })",
      },
      "@legendapp/list/react-native": {
        LegendList: "({ data, renderItem }) => renderItem({ item: data[0], index: 0 })",
      },
      "@/catalog/grid": { CELL: "8", BODY_LINE: "22", grid: "{ row: 56 }" },
      "@/components/IconButton": { IconButton: '"iconButton"' },
      "@/components/Text": { Text: '"text"' },
      "@/motion/Press": { Press: '"press"' },
      "@/library/SpineHead": { SpineRow: "({ children }) => children" },
      "./stagedRows": { useStagedRows: "(data) => data" },
      "./useSongRows": {
        useSongRows: `() => ({
        render: () => null, menu: () => {}, checks: undefined, state: null,
        model: { row: () => ({ title: "Disc 2", accessibilityLabel: "Disc 2" }) },
      })`,
      },
    },
  ),
});

const entry = () =>
  ({ source: { kind: "discHeader", menuLabel: "Disc 2 options" } }) as unknown as ReturnType<
    Parameters<typeof SongList<string>>[0]["song"]
  >;
const list = (selecting: boolean) =>
  createElement(SongList<string>, {
    data: ["disc"],
    keyExtractor: (item) => item,
    song: entry,
    context: { kind: "album", id: "1" },
    onPlay: () => {},
    onMenu: () => {},
    selection: { selecting, isChecked: () => false, toggle: () => {}, start: () => {} },
  });

test("the disc menu's button and long press go while selecting and come back after", async () => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(list(false));
  });
  const shown = (type: string) =>
    tree.root.findAll((node) => (node.type as unknown) === type).length;
  assert.deepEqual([shown("iconButton"), shown("press")], [1, 1]);
  await act(() => tree.update(list(true)));
  assert.deepEqual([shown("iconButton"), shown("press"), shown("text")], [0, 0, 1]);
  await act(() => tree.update(list(false)));
  assert.deepEqual([shown("iconButton"), shown("press")], [1, 1]);
  await act(() => tree.unmount());
});
