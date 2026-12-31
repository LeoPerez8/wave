import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, memo, useLayoutEffect, useRef } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { AccessibilityActionInfo } from "react-native";

import {
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubImports,
  stubModule,
} from "../perf/renderHarness.ts";
import { createRowChecks, RowChecksContext, useRowChecked } from "./rowChecks.ts";
import type { SongListEntry } from "./songListSources.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

test("a new selection renders only the rows whose check flipped (#2488)", () => {
  const checks = createRowChecks();
  const renders = new Map<string, number>();
  const shown = new Map<string, boolean | undefined>();
  const Row = memo(function Row({ rowKey }: { rowKey: string }) {
    const checked = useRowChecked(rowKey, false);
    renders.set(rowKey, (renders.get(rowKey) ?? 0) + 1);
    shown.set(rowKey, checked);
    return null;
  });
  const keys = ["a", "b", "c", "d"];
  const publish = (checked: readonly string[]) =>
    act(() =>
      checks.publish((rowKey) => (keys.includes(rowKey) ? checked.includes(rowKey) : undefined)),
    );
  let renderer: ReactTestRenderer | undefined;
  try {
    publish(["a"]);
    act(() => {
      renderer = create(
        createElement(
          RowChecksContext,
          { value: checks },
          keys.map((rowKey) => createElement(Row, { key: rowKey, rowKey })),
        ),
      );
    });
    assert.deepEqual([...shown.values()], [true, false, false, false]);
    // A drag-select reaches row b, then c.
    publish(["a", "b"]);
    publish(["a", "b", "c"]);
    assert.deepEqual([...shown.values()], [true, true, true, false]);
    assert.deepEqual(Object.fromEntries(renders), { a: 1, b: 2, c: 2, d: 1 });
  } finally {
    act(() => renderer?.unmount());
  }
});

test("a row outside a selecting list, or one it doesn't know, shows its own check", () => {
  const checks = createRowChecks();
  let outside: boolean | undefined;
  let unknown: boolean | undefined;
  function Outside() {
    const checked = useRowChecked("a", true);
    useLayoutEffect(() => {
      outside = checked;
    });
    return null;
  }
  function Unknown() {
    const checked = useRowChecked("z", true);
    useLayoutEffect(() => {
      unknown = checked;
    });
    return null;
  }
  act(() => checks.publish((rowKey) => (rowKey === "a" ? false : undefined)));
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(
        createElement(
          "view",
          null,
          createElement(Outside),
          createElement(RowChecksContext, { value: checks }, createElement(Unknown)),
        ),
      );
    });
    assert.equal(outside, true);
    assert.equal(unknown, true);
  } finally {
    act(() => renderer?.unmount());
  }
});

// TalkBack's actions on a song list's rows (#2411): the real list, rows, drag-select and selection,
// with what the rows draw and the stores around them stubbed.
const listUrls = [
  import.meta.resolve("./SongList.tsx"),
  import.meta.resolve("../selection/useDragSelect.ts"),
  import.meta.resolve("../selection/useListSelection.ts"),
];
const none = "() => new Set()";
const [{ SongList }, { useDragSelect }, { useListSelection }, { AccessibilityInfo }] =
  await loadWithStubs<
    [
      typeof import("./SongList.tsx"),
      typeof import("../selection/useDragSelect.ts"),
      typeof import("../selection/useListSelection.ts"),
      typeof import("react-native"),
    ]
  >([listUrls[0]!, listUrls[1]!, listUrls[2]!, "react-native"], {
    ...nativeStubs(),
    ...stubImports(
      [...listUrls, import.meta.resolve("./useSongRows.tsx"), import.meta.resolve("./SongRow.tsx")],
      /^react$|^@wave\/|^\.\/(?!useRowDirections|stagedRows|useRowMotion|useTurnTaps)|^@\/selection\/|^@\/catalog\/grid$|^@\/localisation\/|^@\/components\/textVariants$|^@\/native\/drawnTextSizes$|^@\/motion\/Motion(Presence|Swap)$|^@\/catalog\/CheckCell$|^\.\/grid$|^react-native-reanimated$/,
      {
        "react-native": {
          View: '"view"',
          useWindowDimensions: "() => ({ width: 400, height: 800, fontScale: 1 })",
          AccessibilityInfo: "{ announceForAccessibility: () => {} }",
        },
        "react-native-gesture-handler": { GestureDetector: "({ children }) => children" },
        "@/library/SpineHead": { SpineRow: "({ children }) => children" },
        "./stagedRows": { useStagedRows: "(data) => data" },
        "./useTurnTaps": { useFingerLift: "() => ({})", useTurnTaps: "() => ({})" },
        "./useRowMotion": {
          useRowMotion: "(rows) => ({ rows, wrap: (row) => row, turned: (key) => key })",
        },
        "./useRowDirections": { useRowDirections: "() => ({})" },
        "@/library/favorites": { useFavoriteIds: none, useFavoriteWithoutFileVideos: none },
        "@/lib/screenSight": { useSightedStore: "(_, get) => get()" },
        "@/playback/hooks": { useCurrentPlayingIds: none },
        "@/playback/PlayHistory": { unavailableStreamedVideos: "{ get: () => new Set() }" },
        "@/native/waveNative": { online: "() => true" },
        "@/ytmusic/YtDownloads": { useSongListDownloads: "() => ({ jobs: [] })" },
        "@/overlay/back": { addScreenBackHandler: "() => () => {}" },
        "@/theme/useThemeColor": { useThemeColor: "(names) => names" },
        "@/motion/Press": { Press: '"press"' },
        "@/components/Text": { Text: '"text"' },
        "@/catalog/Artwork": { Artwork: '"artwork"' },
      },
    ),
    "@/motion/motionDuration": import.meta.resolve("../motion/motionDuration.ts"),
    "react-native-reanimated": stubModule(
      `export * from "${countingReanimated}"; export { default } from "${countingReanimated}"; export const scrollTo = () => {}, useFrameCallback = () => ({ setActive() {} });`,
    ),
    "./miniPlayerClearance": stubModule("export const useMiniPlayerClearance = () => ({})"),
    "@legendapp/list/react-native": stubModule(`
    import { createElement, Fragment } from ${JSON.stringify(import.meta.resolve("react"))};
    export const LegendList = ({ data, renderItem }) =>
      data.map((item, index) => createElement(Fragment, { key: item }, renderItem({ item, index })));
  `),
    ...iconStubs({ IconCircle: "unchecked", IconCircleCheckFilled: "checked" }),
  });

const SONGS = ["Anchor", "Breakwater", "Current", "Driftwood", "Estuary"];
const entry = (title: string) =>
  ({
    source: { kind: "ytMusic", song: { videoId: title, title, artists: ["The Harbor Lights"] } },
  }) as unknown as SongListEntry;
const titleOf = (title: string) => title;

const MOVES = [{ name: "moveDown", label: "Move down" }];

/** A song list that drag-selects, whose rows offer Move down until it selects, as a playlist's. */
function Songs({ moved }: { moved: string[] }) {
  const selection = useListSelection({ items: SONGS, keyOf: titleOf, target: () => null });
  const dragSelect = useDragSelect({
    list: useRef(null),
    data: SONGS,
    keyOf: titleOf,
    selection,
  });
  return createElement(SongList<string>, {
    data: SONGS,
    keyExtractor: titleOf,
    song: entry,
    context: { kind: "playlist", id: "1" },
    onPlay: () => {},
    onMenu: (song, { onSelect }) => onSelect?.(),
    selection,
    dragSelect,
    rowActions: () => (selection.selecting ? [] : MOVES),
    onRowAction: (song, name) => moved.push(`${name} ${song}`),
  });
}

const rowsOf = (tree: ReactTestRenderer) =>
  tree.root.findAll((node) => (node.type as unknown) === "press");
const rowOf = (tree: ReactTestRenderer, title: string) => rowsOf(tree)[SONGS.indexOf(title)]!;
/** The songs whose rows show the check. */
const checked = (tree: ReactTestRenderer) =>
  SONGS.filter((title) => rowOf(tree, title).props["accessibilityState"].checked === true);
/** Runs the action TalkBack lists as [label] on [title]'s row. */
const runAction = async (tree: ReactTestRenderer, title: string, label: string) => {
  const { accessibilityActions, onAccessibilityAction } = rowOf(tree, title).props;
  const action = (accessibilityActions as AccessibilityActionInfo[]).find(
    (offered) => offered.label === label,
  );
  assert.ok(action, `${title}'s row offers ${label}`);
  await act(() => onAccessibilityAction({ nativeEvent: { actionName: action.name } }));
};

/** Runs [check] on the list, and gives what its rows' own actions did. */
const onList = async (check: (tree: ReactTestRenderer) => Promise<void>): Promise<string[]> => {
  const moved: string[] = [];
  // The drag-select cancels its edge scroll's frame as the list goes.
  const originalCancel = globalThis.cancelAnimationFrame;
  globalThis.cancelAnimationFrame = () => {};
  let tree: ReactTestRenderer | undefined;
  try {
    await act(() => {
      tree = create(createElement(Songs, { moved }));
    });
    await check(tree!);
  } finally {
    await act(() => tree?.unmount());
    globalThis.cancelAnimationFrame = originalCancel;
  }
  return moved;
};

test("Select to here checks the songs from the last checked one to its row, and says the count", async (t) => {
  const said: string[] = [];
  t.mock.method(AccessibilityInfo, "announceForAccessibility", (text: string) => said.push(text));
  const moved = await onList(async (tree) => {
    // The long press's menu, then its Select.
    await act(() => rowOf(tree, "Breakwater").props["onLongPress"]());
    assert.deepEqual(checked(tree), ["Breakwater"]);
    await runAction(tree, "Driftwood", "Select to here");
    assert.deepEqual(checked(tree), ["Breakwater", "Current", "Driftwood"]);
  });
  assert.deepEqual(said, ["3 selected"]);
  assert.deepEqual(moved, []);
});

test("Move down on a list that can drag-select moves its song", async () => {
  const moved = await onList((tree) => runAction(tree, "Current", "Move down"));
  assert.deepEqual(moved, ["moveDown Current"]);
});
