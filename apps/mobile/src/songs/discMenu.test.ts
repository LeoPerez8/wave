import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// A disc head's menu does nothing while selecting, so its button isn't there then (#2640).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./SongList.tsx");
const react = JSON.stringify(import.meta.resolve("react"));
const [{ SongList, SongPreview }] = await loadWithStubs<[typeof import("./SongList.tsx")]>([url], {
  ...nativeStubs(),
  ...stubImports(
    [url],
    /^react$|^@wave\/|^\.\/rowChecks$|^\.\/rowInset$|^@\/selection\/selectToHere$/,
    {
      "react-native": {
        View: '"view"',
        useWindowDimensions: "() => ({ height: 800, fontScale: globalThis.waveFontScale ?? 1 })",
      },
      "@/catalog/grid": {
        CELL: "8",
        DISC_MENU: "48",
        discHeadHeight: "(_index, fontScale) => Math.max(48, Math.ceil(22 * fontScale) + 8)",
        grid: "{ row: 56 }",
      },
      "@/components/IconButton": { IconButton: '"iconButton"' },
      "@/components/Text": { Text: '"text"' },
      "@/motion/Press": { Press: '"press"' },
      "@/library/SpineHead": { SpineRow: "({ children }) => children" },
      "@/lib/stagedCount": { useStagedCount: "(plan) => plan[0]" },
      "./stagedRows": { useStagedRows: "(data) => data" },
      "./useRowMotion": {
        useRowMotion: "(rows) => ({ rows, wrap: (row) => row, turned: (key) => key })",
      },
      "./useSongRows": {
        useSongRows: `({ selection, decorateRow }) => ({
        render: (item, index) => decorateRow(null, item, index),
        menu: () => {}, checks: undefined, state: selection.selecting,
        model: { row: () => ({ title: "Disc 2", accessibilityLabel: "Disc 2" }) },
      })`,
      },
    },
  ),
  // Like Legend List, a drawn row renders again only when its item or extraData changes.
  "@legendapp/list/react-native": stubModule(`
    import { createElement, memo } from ${react};
    const Cell = memo(
      ({ item, renderItem }) => renderItem({ item, index: 0 }),
      (before, after) => before.item === after.item && before.extraData === after.extraData,
    );
    export const LegendList = ({ data, renderItem, extraData, keyExtractor }) =>
      data.map((item) => createElement(Cell, { key: keyExtractor(item, 0), item, renderItem, extraData }));
  `),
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

test("a new text size draws every mounted row again, with what its list wraps it in (#2755)", async () => {
  // A playlist boxes its songs at the row's height: one drawn at text 1.3 kept its 70 dp box back
  // at 1.0, with a gap over and under the song.
  const phone = globalThis as { waveFontScale?: number };
  const rowHeights: Record<number, number> = { 1: 56, 2: 100 };
  const page = (fontScale: number) => {
    phone.waveFontScale = fontScale;
    const { props } = list(false);
    return createElement(SongList<string>, {
      ...props,
      data: ["disc", "song"],
      song: (item) => (item === "disc" ? entry() : ({ source: { kind: "library" } } as never)),
      decorateRow: () => createElement("box", { height: rowHeights[fontScale] }),
    });
  };
  let tree!: ReactTestRenderer;
  const heights = () => {
    const [box] = tree.root.findAll((node) => (node.type as unknown) === "box");
    const [head] = tree.root.findAll(
      ({ type, props }) => (type as unknown) === "view" && props["style"]?.height !== undefined,
    );
    return [head!.props["style"].height, box!.props["height"]];
  };
  try {
    await act(() => {
      tree = create(page(2));
    });
    const [large] = heights();
    await act(() => tree.update(page(1)));
    const [small, box] = heights();
    assert.equal(box, 56, "the song's box");
    assert.ok(small < large, `the disc's head: ${large} dp, then ${small} dp`);
    await act(() => tree.update(page(2)));
    assert.equal(heights()[1], 100);
  } finally {
    delete phone.waveFontScale;
    await act(() => tree.unmount());
  }
});

test("song previews stage their first frame but fill switched filters immediately", async () => {
  const preview = (immediate: boolean) =>
    createElement(SongPreview<string>, {
      ...list(false).props,
      data: ["one", "two", "three", "four", "five"],
      immediate,
      decorateRow: () => createElement("box"),
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(preview(false));
  });
  try {
    const count = () => tree.root.findAllByType("box" as never).length;
    assert.equal(count(), 3);
    await act(() => tree.update(preview(true)));
    assert.equal(count(), 5);
  } finally {
    await act(() => tree.unmount());
  }
});

test("a downloaded album song keeps the stream's mounted cell when the Library takes over", async () => {
  const page = (saved: boolean) =>
    createElement(SongList<string>, {
      ...list(false).props,
      data: [saved ? "17" : "yt:video"],
      song: () =>
        ({
          source: { kind: saved ? "library" : "ytMusic", song: { videoId: "video", id: 17 } },
          state: { album: "Artist", leading: { kind: "trackNumber", number: 3 } },
        }) as never,
      decorateRow: () => createElement("song"),
    });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(page(false));
  });
  const cell = () => tree.root.find((n) => (n.type as unknown) === "song");
  try {
    const before = cell();
    await act(() => tree.update(page(true)));
    assert.ok(cell() === before);
  } finally {
    await act(() => tree.unmount());
  }
});
