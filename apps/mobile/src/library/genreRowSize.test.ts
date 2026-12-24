import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const phone = globalThis as { waveFontScale?: number };
const url = import.meta.resolve("./BrowseLists.tsx");
const react = JSON.stringify(import.meta.resolve("react"));
const kept = "globalThis.waveGenreSelection ??= { selecting: false, isChecked: () => false }";
const [{ GenresList }] = await loadWithStubs<[typeof import("./BrowseLists.tsx")]>([url], {
  ...nativeStubs(),
  ...stubImports([url], /^react$|^@wave\//, {
    "react-native": {
      View: '"view"',
      useWindowDimensions: "() => ({ fontScale: globalThis.waveFontScale ?? 1 })",
    },
    "@/localisation/localisation": {
      useLocalisation: "() => ({ strings: { library: { kindCounts: { genre: () => '' } } } })",
    },
    "@/catalog/grid": { CELL: "8", grid: "{ margin: 20 }", twoLineRowHeight: "() => 56" },
    "@/catalog/GenreBarRow": {
      GenreBarRow: '"genre"',
      genreRowHeight: "(fontScale) => 34 + 22 * fontScale",
    },
    "@/catalog/PlayShuffle": { ONE_LINE_ACTION_ROOM: "48", LineWithActions: '"line"' },
    "@/lib/useListScroll": { useListScroll: "() => ({ legendProps: {} })" },
    "@/selection/useListSelection": { useListSelection: `() => (${kept})` },
    "@/selection/selectableRow": { selectableRow: "() => ({})" },
    "./browseSort": { useBrowseSort: '() => "name"' },
    "./sharedQueries": { useLibraryQueryState: '() => "ready"' },
    "./hooks": {
      useGenres:
        "() => (globalThis.waveGenres ??= [{ id: 1, name: 'Rock', sort: 'rock', trackCount: 3 }])",
    },
    "./FindInPlaylist": {
      FindFrame: "({ children }) => children",
      useFindInLegendList: "(list, items) => ({ shown: items, found: null })",
    },
    "./SpineHead": { SpineRow: "({ children }) => children" },
    "./useSpine": { useSpine: "() => ({ show: false, rowInset: 0 })" },
  }),
  // Like Legend List, a drawn row renders again only when its item or extraData changes.
  "@legendapp/list/reanimated": stubModule(`
    import { createElement, memo } from ${react};
    const Cell = memo(
      ({ item, renderItem }) => renderItem({ item, index: 0 }),
      (before, after) => before.item === after.item && before.extraData === after.extraData,
    );
    export const AnimatedLegendList = ({ data, renderItem, extraData, getFixedItemSize }) =>
      createElement("list", { rowHeight: getFixedItemSize() },
        data.map((item) => createElement(Cell, { key: item.id, item, renderItem, extraData })));
  `),
});

test("a new text size gives the genres already drawn their new height (#2755)", async () => {
  let tree!: ReactTestRenderer;
  const page = (fontScale: number) => {
    phone.waveFontScale = fontScale;
    return createElement(GenresList, { empty: "" });
  };
  const heights = () =>
    (["list", "genre"] as const).map((name) => {
      const [found] = tree.root.findAll(({ type }) => (type as unknown) === name);
      return found!.props[name === "list" ? "rowHeight" : "height"];
    });
  try {
    await act(() => {
      tree = create(page(1));
    });
    assert.deepEqual(heights(), [56, 56]);
    await act(() => tree.update(page(2)));
    assert.deepEqual(heights(), [78, 78]);
    await act(() => tree.update(page(1)));
    assert.deepEqual(heights(), [56, 56]);
  } finally {
    delete phone.waveFontScale;
    await act(() => tree.unmount());
  }
});
