import assert from "node:assert/strict";
import { test } from "node:test";
import { libraryHealth } from "@wave/core";
import { createElement, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// The Look preview bar floats at the bottom of Library Health's pages and Music folders: their
// last rows and fixed buttons stay clear of it (#2641).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const phone = { room: 0, count: {}, copies: 2, selected: null as number | null };
Object.assign(globalThis, { __previewBar: phone });

const MODULES = [
  "./LibraryHealthPage.tsx",
  "./LibraryHealthDuplicates.tsx",
  "./LibraryHealthVideos.tsx",
  "./LibraryHealthList.tsx",
  "./PlaylistHealthList.tsx",
  "../app/music-folders.tsx",
  "./BottomAction.tsx",
].map((path) => import.meta.resolve(path));

const FAKES = {
  "react-native": {
    ScrollView: `"scroll"`,
    View: `"view"`,
    useWindowDimensions: `() => ({ width: 360, fontScale: 1 })`,
  },
  "@legendapp/list/react-native": { LegendList: `"scroll"` },
  "react-native-safe-area-context": { useSafeAreaInsets: `() => ({ bottom: 24 })` },
  "@/catalog/grid": { CELL: "8", grid: `{ row: 56, margin: 16 }`, twoLineRowHeight: `() => 56` },
  "@/catalog/Hairline": { Hairline: `"hairline"` },
  "@/catalog/SkeletonLine": { SkeletonLine: `"skeletonLine"` },
  "@/chrome/previewBarRoom": { usePreviewBarRoom: `() => globalThis.__previewBar.room` },
  "@/components/IconButton": { IconButton: `"iconButton"` },
  "@tabler/icons-react-native/IconCheck": { default: `"check"` },
  "@/theme/useThemeColor": { useThemeColor: `() => "accent"` },
  "@/components/ScanProgressBanner": { ScanProgressBanner: `"banner"` },
  "@/components/ScreenHeader": { ScreenHeader: `"header"` },
  "@/components/Text": { Text: `"words"` },
  "@/components/TextButton": { TextButton: `"button"` },
  "@/lib/useListScroll": { useListScroll: `() => ({})` },
  "@/library/entrySwaps": { useEntrySwaps: `() => []` },
  "@/library/findLyricsAndGenre": {
    useFixSongsRun: `() => ({ status: "idle" })`,
    useHealthFixedCount: `() => 0`,
  },
  "@/library/hooks": {
    useLoadedExcludedFolders: `() => null`,
    useLoadedScanRoots: `() => null`,
    useScanStatus: `() => "idle"`,
  },
  "@/library/libraryHealth": {
    duplicateChoices: `() => [{ title: "Example song", artist: "Example artist", album: "Example album", choice: { keep: { id: 1, path: "/Music/keep.flac", sizeBytes: 1000, bitrateKbps: 900, plays: 4, favorite: true, playlistNames: ["Favorites"] }, drop: Array.from({length: globalThis.__previewBar.copies-1},(_,i)=>({copy:{id:i+2,path:"/Music/copy"+i+".mp3",sizeBytes:2000+i,bitrateKbps:128+i,plays:i+1,favorite:false,playlistNames:[]}})) } }]`,
    keepCopy: `(_key,id) => { globalThis.__previewBar.selected=id; }`,
    healthContext: `() => ({ online: true, lookupsOn: true, running: false, videoSwap: null })`,
    healthRow: `() => ({ action: null, disabled: false })`,
    healthRunning: `() => false`,
    useHealthCount: `() => globalThis.__previewBar.count`,
    useHealthOnline: `() => true`,
    useHealthView: `() => ({ run: { sent: {}, lookedUp: {}, stopped: null }, kept: new Map(), resolvingDuplicates: false })`,
    // A swap running, so the page and Music Videos have their fixed button.
    useVideoSwapRun: `() => ({ ids: [1], done: 0, swapped: [] })`,
  },
  "@/library/playlistHealth": {
    usePlaylistHealth: `() => ({
      status: "ready",
      byId: new Map(),
      onlineOnly: [],
      health: { repeated: [{ ids: [1] }], ids: { notFound: [], unavailable: [], onlineOnly: [] } },
    })`,
  },
  "@/localisation/localisation": {
    useLocalisation: `await (async () => {
      const { catalogueOf } = await import(${JSON.stringify(import.meta.resolve("@wave/core"))});
      const localisation = { language: "en", strings: catalogueOf("en") };
      return () => localisation;
    })()`,
  },
  "@/motion/Press": { Press: `"press"` },
  "@/motion/HeldScrollLock": { HeldScrollView: `"scroll"` },
  "@/pageGradient/PageGradient": { PageTopGradient: `"gradient"` },
  "@/songs/SongList": { SongPreview: `"songs"` },
  "@/songs/stagedRows": { useStagedRows: `(rows) => rows` },
  "./SettingsPage": {
    SECTION_GAP: "40",
    SettingsEditorScreen: `"page"`,
    SettingsPageRow: `"pageRow"`,
    SettingsSectionHeading: `"heading"`,
  },
};

const [page, duplicates, videos, list, playlists, folders] = await loadWithStubs<
  [
    typeof import("./LibraryHealthPage.tsx"),
    typeof import("./LibraryHealthDuplicates.tsx"),
    typeof import("./LibraryHealthVideos.tsx"),
    typeof import("./LibraryHealthList.tsx"),
    typeof import("./PlaylistHealthList.tsx"),
    typeof import("../app/music-folders.tsx"),
  ]
>(
  MODULES as never,
  {
    ...stubImports(
      MODULES,
      /^(?:react|@wave\/core|\.\/LibraryHealthPage|\.\/BottomAction)$/,
      FAKES,
    ),
    "react-native-reanimated": stubModule(`export default { ScrollView: "scroll" };`),
  },
  { compiled: true },
);

const BAR = 64;
const COUNTING = { status: "counting", total: null };
/** A count that found nothing wrong: its lists are empty, and still have their scroll. */
const COUNTED = {
  status: "ready",
  files: [],
  health: libraryHealth([], new Set()),
  rows: { albums: new Map(), songs: new Map() },
};

/** The bottom padding of the page's scroll and of its fixed button's bar, when it has one. */
const paddings = (screen: ComponentType<never>, props: object, room: number) => {
  phone.room = room;
  let tree: ReactTestRenderer | undefined;
  act(() => {
    tree = create(createElement(screen, props as never));
  });
  const scroll = tree!.root.findByType("scroll" as never).props.contentContainerStyle;
  const bars = tree!.root
    .findAllByType("view" as never)
    .filter((view) => view.props.className === "bg-background")
    .map((bar) => bar.props.style);
  act(() => tree!.unmount());
  return [scroll, ...bars].map((style: { paddingBottom: number }) => style.paddingBottom);
};

const PAGES: readonly [string, ComponentType<never>, object, object, number][] = [
  ["Library Health", page.LibraryHealthPage, {}, COUNTING, 2],
  ["Duplicates", duplicates.LibraryHealthDuplicates, { group: null }, { status: "ready" }, 2],
  ["Music Videos", videos.LibraryHealthVideos, {}, COUNTING, 2],
  ["No Cover", list.LibraryHealthList, { list: "cover" }, COUNTED, 1],
  ["Left as Is", list.LibraryHealthList, { list: "left" }, COUNTED, 1],
  ["Repeated", playlists.PlaylistHealthList, { list: "repeated" }, COUNTING, 2],
  ["Swapped for You", playlists.PlaylistHealthList, { list: "swapped" }, COUNTING, 1],
  ["Music folders", folders.default, {}, COUNTING, 1],
];

for (const [name, screen, props, count, places] of PAGES)
  test(`${name} keeps its last row and button clear of a Look's preview bar`, () => {
    phone.count = count;
    const plain = paddings(screen, props, 0);
    assert.equal(plain.length, places);
    assert.deepEqual(
      paddings(screen, props, BAR),
      plain.map((padding) => padding + BAR),
    );
  });

test("Library Health puts manual choices before automatic repairs and expands its zero summary", () => {
  phone.count = COUNTED;
  let tree: ReactTestRenderer | undefined;
  act(() => {
    tree = create(createElement(page.LibraryHealthPage));
  });
  const labels = () =>
    tree!.root
      .findAllByType("words" as never)
      .map((node) => node.props.children)
      .flat();
  const headings = () =>
    tree!.root.findAllByType("heading" as never).map((node) => node.props.children);
  assert.ok(headings().includes("Automatic fixes"));
  assert.ok(headings().includes("Manual decisions"));
  assert.ok(headings().indexOf("Manual decisions") < headings().indexOf("Automatic fixes"));
  assert.ok(labels().includes("6 categories clear"));
  const summary = tree!.root
    .findAllByType("press" as never)
    .find((node) => String(node.props.accessibilityLabel).startsWith("Show clear categories"));
  assert.ok(summary);
  act(() => summary!.props.onPress());
  assert.ok(labels().includes("No Cover"));
  assert.ok(labels().includes("No Lyrics"));
  act(() => tree!.unmount());
});

test("Duplicates compare two and three copies and selecting a copy only moves the keep choice", () => {
  phone.count = COUNTED;
  for (const copies of [2, 3]) {
    phone.copies = copies;
    phone.selected = null;
    let tree: ReactTestRenderer | undefined;
    act(() => {
      tree = create(createElement(duplicates.LibraryHealthDuplicates, { group: null }));
    });
    assert.ok(tree!.root.findAllByType("scroll" as never).some((node) => node.props.horizontal));
    const choices = tree!.root
      .findAllByType("button" as never)
      .filter((node) => node.props.accessibilityRole === "radio");
    assert.equal(choices.length, copies);
    assert.equal(choices.filter((node) => node.props.accessibilityState.selected).length, 1);
    assert.ok(choices.every((node) => String(node.props.label).startsWith("Select the ")));
    const facts = tree!.root.findAllByType("words" as never).map((node) => node.props.children);
    assert.ok(facts.includes("Quality"));
    assert.ok(facts.includes("Favorite"));
    act(() => choices.find((node) => !node.props.accessibilityState.selected)!.props.onPress());
    assert.equal(phone.selected, 2);
    act(() => tree!.unmount());
  }
});
