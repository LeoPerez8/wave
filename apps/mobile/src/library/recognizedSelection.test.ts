import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, Fragment, useLayoutEffect, type ReactElement } from "react";
import { act, create } from "react-test-renderer";
import type { SongRow } from "@wave/client";
import type { RecognizeMatch } from "@wave/core";

import type { NativeYtSong } from "../native/waveYtMusic.ts";
import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";
import type { ActionItems } from "../playback/actionTargets.ts";
import type { RecognizedRow, useRecognizedSelection } from "./recognizedSelection.ts";
import type { RecognizedSongEntry } from "./recognizedSongs.ts";

// Selecting recognized songs (#2668): what a checked match acts as, that a day's heading can't be
// checked, and that a match which leaves the list leaves the selection.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Page {
  /** The Library's songs, or null while they are being read. */
  library: readonly SongRow[] | null;
  /** The queries asked for: null while none is wanted. */
  readonly asked: unknown[];
  /** What drag-select was given last. */
  drag: { readonly canCheck: (row: RecognizedRow) => boolean } | null;
  /** The menu opened last. */
  menu: ((close: () => void) => ReactElement<MenuProps>) | null;
  readonly removed: number[];
}
interface MenuProps {
  readonly entries: readonly {
    readonly action: string;
    readonly destructive?: boolean;
    readonly onPress: () => void;
  }[];
}
const page: Page = { library: [], asked: [], drag: null, menu: null, removed: [] };
Object.assign(globalThis, { recognizedSelectionTest: page });
const PAGE = "globalThis.recognizedSelectionTest";

const at = (path: string) => import.meta.resolve(path);
const urls = [
  at("./recognizedSelection.ts"),
  at("./recognizedSongMenu.tsx"),
  at("../selection/useListSelection.ts"),
];
const [recognized, menu, selection] = await loadWithStubs<
  [
    typeof import("./recognizedSelection.ts"),
    typeof import("./recognizedSongMenu.tsx"),
    typeof import("../selection/selection.ts"),
  ]
>([urls[0]!, urls[1]!, at("../selection/selection.ts")], {
  ...nativeStubs(),
  ...stubImports(urls, /^react$|^@wave\/|^@\/selection\/(?!useDragSelect)|^\.\/selection$/, {
    "@/selection/useDragSelect": {
      useDragSelect: `(options) => { ${PAGE}.drag = options; return {}; }`,
    },
    "@/ytmusic/libraryFinder": { libraryFinderForRows: "() => () => null" },
    "@/localisation/localisation": {
      currentLocalisation: `() => ({
          strings: { recognizedSongs: { remove: "Remove" }, itemActions: { labels: { select: "Select" } } },
        })`,
    },
    "./hooks": { libraryListQueries: '{ songs: "songs" }' },
    "./sharedQueries": {
      useLibraryQuery: `(query, fallback) => {
          ${PAGE}.asked.push(query);
          return query === null ? fallback : ${PAGE}.library;
        }`,
    },
    "./dragSelectPreview.ts": { useDragSelectPreview: "() => {}" },
    "./recognizedSongs": { removeRecognizedSong: `(id) => { ${PAGE}.removed.push(id); }` },
    "@/overlay/overlay": { openOverlay: `({ render }) => { ${PAGE}.menu = render; }` },
    "@/overlay/MenuChoices": { MenuChoices: "() => null" },
    "@/motion/pressedRect": { pressedRect: "() => null" },
    "@/overlay/back": { addScreenBackHandler: "() => () => {}" },
  }),
});

const heard = (title: string) => ({
  title,
  artist: "Night Ferry",
  album: null,
  coverUrl: null,
  isrc: null,
  releaseYear: null,
});
const streamed: NativeYtSong = {
  videoId: "low-lamp",
  title: "Low Lamp",
  artists: ["Night Ferry"],
  album: null,
  durationMs: 200_000,
  artworkUrl: null,
  albumId: null,
  explicit: false,
};
const row = (id: number, match: RecognizeMatch<NativeYtSong>): RecognizedRow => ({
  kind: "song",
  key: `song:${id}`,
  song: { id, at: id, match, files: null },
});
const unsearched = { title: "Glass Tide", artists: ["Night Ferry"], album: null } as const;
const day: RecognizedRow = { kind: "day", key: "day:today", title: "Today" };
const inLibrary = row(1, {
  song: heard("Harbor Lights"),
  result: {
    kind: "library",
    trackId: 7,
    song: { ...unsearched, title: "Harbor Lights", durationMs: null, artworkUrl: null },
  },
});
const onYtMusic = row(2, { song: heard("Low Lamp"), result: { kind: "stream", song: streamed } });
const neverFound = row(3, { song: heard("Glass Tide"), result: null });
const rows = [day, inLibrary, onYtMusic, neverFound];
const track = { id: 7, title: "Harbor Lights" } as unknown as SongRow;

let shown: readonly RecognizedRow[] = rows;
let list!: ReturnType<typeof useRecognizedSelection>["selection"];
let bar: ActionItems | null = null;
let count: number | null = null;
function List() {
  const { selection: current } = recognized.useRecognizedSelection(
    shown,
    { current: null },
    {} as Parameters<typeof useRecognizedSelection>[2],
  );
  useLayoutEffect(() => {
    list = current;
  });
  return null;
}
function Chrome() {
  const target = selection.useSelectedTarget();
  const summary = selection.useSelectionSummary();
  useLayoutEffect(() => {
    bar = target;
    count = summary?.count ?? null;
  });
  return null;
}

/** Runs [check] with the list up; `show` draws it again over other rows. */
const onScreen = async (
  check: (show: (next: readonly RecognizedRow[]) => Promise<void>) => Promise<void>,
) => {
  Object.assign(page, { library: [track] });
  page.asked.length = 0;
  shown = rows;
  const screen = () => createElement(Fragment, null, createElement(List), createElement(Chrome));
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(screen());
  });
  try {
    await check(async (next) => {
      shown = next;
      await act(async () => tree.update(screen()));
    });
  } finally {
    await act(async () => selection.endSelection());
    await act(async () => tree.unmount());
  }
};

test("each checked match acts as its Library song, its YT Music song or an unsearched song", () =>
  onScreen(async () => {
    await act(async () => list.start(inLibrary));
    await act(async () => selection.selectAllInList());
    assert.equal(count, 3);
    assert.deepEqual(bar, {
      kind: "track",
      items: [
        { song: track },
        { ytSong: streamed },
        { unsearched: { ...unsearched, durationMs: null, artworkUrl: null } },
      ],
    });
  }));

test("the Library is read only while selecting, and the bar waits for it", () =>
  onScreen(async (show) => {
    assert.deepEqual(new Set(page.asked), new Set([null]));
    page.library = null;
    await act(async () => list.start(onYtMusic));
    assert.equal(page.asked.at(-1), "songs");
    assert.equal(bar, null);
    page.library = [track];
    await show(rows);
    assert.deepEqual(bar, { kind: "track", items: [{ ytSong: streamed }] });
  }));

test("a day's heading can't be checked, and a drag passes over it", () =>
  onScreen(async () => {
    assert.equal(list.checkable?.(day), false);
    assert.equal(page.drag?.canCheck(day), false);
    assert.equal(page.drag?.canCheck(inLibrary), true);
  }));

test("a match that leaves the list is unchecked, and the last one ends the selection", () =>
  onScreen(async (show) => {
    await act(async () => list.start(inLibrary));
    await act(async () => list.toggle(onYtMusic));
    const newer = row(4, { song: heard("Slow Ferry Home"), result: null });
    await show([day, newer, inLibrary, neverFound]);
    assert.equal(count, 1, "the new match comes in unchecked");
    assert.equal(list.isChecked(newer), false);
    assert.deepEqual(bar, { kind: "track", items: [{ song: track }] });
    await show([day, newer, neverFound]);
    assert.equal(list.selecting, false);
    assert.equal(bar, null);
  }));

test("a row's menu offers Select above Remove", () => {
  let selected = 0;
  let closed = 0;
  const entry = (inLibrary as { readonly song: RecognizedSongEntry }).song;
  menu.openRecognizedSongMenu(entry, { onSelect: () => selected++ });
  const { entries } = page.menu!(() => closed++).props;
  assert.deepEqual(
    entries.map(({ action, destructive = false }) => [action, destructive]),
    [
      ["select", false],
      ["removeRecognized", true],
    ],
  );
  entries[0]!.onPress();
  assert.deepEqual([selected, closed, page.removed], [1, 1, []]);
  entries[1]!.onPress();
  assert.deepEqual([selected, closed, page.removed], [1, 2, [1]]);
});
