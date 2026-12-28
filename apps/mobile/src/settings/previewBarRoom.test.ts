import assert from "node:assert/strict";
import { test } from "node:test";
import { libraryHealth, catalogueOf } from "@wave/core";
import { createElement, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { motionStubs, resize } from "./settingsMotionHarness.ts";
import {
  loadWithStubs,
  stubImports,
  resetTimedAnimations,
  timedAnimations,
} from "../perf/renderHarness.ts";

// The Look preview bar floats at the bottom of Library Health's pages and Music folders: their
// last rows and fixed buttons stay clear of it (#2641).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const phone = { room: 0, count: {}, swapping: true };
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
  "@/components/ScanProgressBanner": { ScanProgressBanner: `"banner"` },
  "@/components/ScreenHeader": { ScreenHeader: `"header"` },
  "@/components/Text": { Text: `"words"` },
  "@/components/TextButton": { TextButton: `"button"` },
  "@/lib/useListScroll": { useListScroll: `() => ({})` },
  "@/library/genreUpdates": { useUpdatedGenres: "()=>[]" },
  "@/settings/lyricsAndGenre": { useLyricsAndGenreLookupsEnabled: "()=>true" },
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
    duplicateChoices: `() => [{ title: "Example song", artist: "Example artist", album: "Example album", choice: { keep: { id: 1, path: "/Music/keep.flac", sizeBytes: 1000, bitrateKbps: 900, plays: 4, favorite: true, playlistNames: ["Favorites"] }, drop: [{ copy: { id: 2, path: "/Music/remove.mp3", sizeBytes: 2000, bitrateKbps: 128, plays: 1, favorite: false, playlistNames: [] } }] } }]`,
    healthContext: `() => ({ online: true, lookupsOn: true, running: false, videoSwap: null })`,
    healthRow: `() => ({ action: null, disabled: false })`,
    healthRunning: `() => false`,
    useHealthCount: `() => globalThis.__previewBar.count`,
    useHealthOnline: `() => true`,
    useHealthView: `() => ({ run: { sent: {}, lookedUp: {}, stopped: null }, kept: new Map(), resolvingDuplicates: false })`,
    // A swap running, so the page and Music Videos have their fixed button.
    useVideoSwapRun: `() => globalThis.__previewBar.swapping ? ({ ids: [1], done: 0, swapped: [] }) : null`,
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
    ...motionStubs,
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

test("Library Health separates automatic and manual decisions and expands its zero summary", () => {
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

test("Duplicates compare every file in side-by-side columns with explicit keep and remove actions", () => {
  phone.count = COUNTED;
  let tree: ReactTestRenderer | undefined;
  act(() => {
    tree = create(createElement(duplicates.LibraryHealthDuplicates, { group: null }));
  });
  assert.ok(tree!.root.findAllByType("scroll" as never).some((node) => node.props.horizontal));
  const labels = tree!.root.findAllByType("button" as never).map((node) => node.props.label);
  assert.ok(labels.includes("Keep"));
  assert.ok(labels.includes("Remove"));
  const facts = tree!.root.findAllByType("words" as never).map((node) => node.props.children);
  assert.ok(facts.includes("Quality"));
  assert.ok(facts.includes("Favorite"));
  act(() => tree!.unmount());
});

test("counting resolves to the remaining repair, then the fixed action collapses", () => {
  phone.swapping = false;
  phone.count = COUNTING;
  const song = {
    id: 1,
    path: "/1.mp3",
    albumId: 1,
    recordingKey: null,
    durationMs: 100000,
    genre: "Rock",
    trackNumber: 1,
    year: 2020,
    explicit: "clean" as const,
    thumbPath: "cover.jpg",
    albumless: null,
  };
  let tree!: ReactTestRenderer;
  const render = () => createElement(page.LibraryHealthPage);
  act(() => {
    tree = create(render());
  });
  const scroll = tree.root.findByType("scroll" as never);
  const action = () =>
    tree.root.findAllByType("button" as never).find((n) => n.props.variant === "pill");
  const count = (hasLyrics: boolean) => {
    phone.count = { ...COUNTED, health: libraryHealth([{ ...song, hasLyrics }]) };
    act(() => tree.update(render()));
  };
  assert.ok(scroll.findAllByType("skeletonLine" as never).length > 0);
  count(false);
  assert.equal(scroll.findAllByType("skeletonLine" as never).length, 0);
  assert.ok(action());
  const footer = tree.root.findByType("page" as never).children.at(-1);
  assert.ok(footer && typeof footer !== "string");
  resetTimedAnimations();
  resize(footer, 96);
  count(true);
  resize(footer, 0);
  assert.equal(timedAnimations(), 1);
  assert.equal(action(), undefined);
  assert.ok(
    scroll
      .findAllByType("words" as never)
      .some((n) => n.props.children === catalogueOf("en").libraryHealth.allInOrderLine),
  );
  act(() => tree.unmount());
});
