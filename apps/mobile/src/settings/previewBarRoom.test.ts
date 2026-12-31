import assert from "node:assert/strict";
import { test } from "node:test";
import { libraryHealth, catalogueOf } from "@wave/core";
import { createElement, type ComponentType } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { motionStubs, resize } from "./settingsMotionHarness.ts";
import {
  iconStubs,
  loadWithStubs,
  stillFlights,
  stubImports,
  resetTimedAnimations,
  timedAnimations,
} from "../perf/renderHarness.ts";

// The Look preview bar floats at the bottom of Library Health's pages and Music folders: their
// last rows and fixed buttons stay clear of it (#2641).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const phone = {
  room: 0,
  swapping: true,
  width: 320,
  count: {},
  copies: 2,
  selected: null as number | null,
};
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
    useWindowDimensions: `() => ({ width: globalThis.__previewBar.width, fontScale: 1 })`,
    StyleSheet: `({ flatten: style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean)) })`,
  },
  "@/motion/MotionSwap": {
    MotionSwap: `({ children }) => children`,
    MotionTint: `() => null`,
  },
  "@legendapp/list/reanimated": { AnimatedLegendList: `"scroll"` },
  "@/motion/Crossfade": { Crossfade: `({ children }) => children` },
  "@/motion/Appear": { Appear: `({ children }) => children ?? null` },
  "@/motion/MotionPresence": {
    MotionPresence: `({ shown, children }) => (shown ? children : null)`,
  },
  "@/motion/MotionBar": { MotionBar: `"bar"` },
  "react-native-safe-area-context": { useSafeAreaInsets: `() => ({ bottom: 24 })` },
  "@/catalog/grid": {
    CELL: "8",
    grid: `{ row: 56, margin: 24, rowCover:48 }`,
    twoLineRowHeight: `() => 56`,
  },
  "@/catalog/Hairline": { Hairline: `"hairline"` },
  "@/catalog/SkeletonLine": { SkeletonLine: `"skeletonLine"` },
  "@/chrome/previewBarRoom": { usePreviewBarRoom: `() => globalThis.__previewBar.room` },
  "@/components/IconButton": { IconButton: `"iconButton"` },
  "@tabler/icons-react-native/IconCheck": { default: `"check"` },
  "@/theme/useThemeColor": { useThemeColor: `color => color` },
  "@/components/ScanProgressBanner": { ScanProgressBanner: `"banner"` },
  "@/components/ScreenHeader": { ScreenHeader: `"header"` },
  "@/components/Text": { Text: `"words"` },
  "./Text": { PlainText: '"words"' },
  "@/catalog/Artwork": { Artwork: '"artwork"' },
  "@/settings/lyricsAndGenre": { useLyricsAndGenreLookupsEnabled: "()=>true" },
  "@/library/genreUpdates": { useUpdatedGenres: "()=>[]" },
  "@/library/autoFix": { useAutoFixWeek: "()=>0" },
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
    duplicateChoices: `() => {
      const {selected, copies} = globalThis.__previewBar;
      const files = [
        {id:1,path:"/Music/keep.flac",sizeBytes:1000,bitrateKbps:900,plays:4,favorite:true,playlistNames:["Favorites"]},
        ...Array.from({length:copies-1},(_,i)=>({id:i+2,path:"/Music/copy"+i+".mp3",sizeBytes:2000+i,bitrateKbps:128+i,plays:i+1,favorite:false,playlistNames:[]}))
      ];
      const keep = files.find(file=>file.id===selected) ?? files[0];
      return [{thumbPath:"cover.jpg",title:"Example song",artist:"Example artist",album:"Example album",
        choice:{keep,drop:files.filter(file=>file!==keep).map(copy=>({copy}))}}];
    }`,
    keepCopy: `(_key,id) => { globalThis.__previewBar.selected=id; }`,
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
      health: { entries:2, playlists:1, onlineOnlyBytes:0, repeated: [{ ids: [1] }], ids: { notFound: [], unavailable: [], onlineOnly: [] } },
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
  "@/songs/SongList": { SongList: `"songs"` },
  "@/songs/stagedRows": { useStagedRows: `(rows) => rows` },
  "./RepairLabel": { RepairLabel: `"repair"` },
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
      [
        ...MODULES,
        import.meta.resolve("../components/TextButton.tsx"),
        import.meta.resolve("./HealthListBody.tsx"),
        import.meta.resolve("../components/DisclosureChevron.tsx"),
      ],
      /^(?:react|@\/components\/TextButton|\.\/textVariants|\.\/buttonAppearance|@wave\/core|\.\/LibraryHealthPage|\.\/BottomAction|\.\/HealthListBody|@\/components\/DisclosureChevron)$/,
      FAKES,
    ),
    ...motionStubs,
    ...stillFlights,
    ...iconStubs({ IconCheck: "check", IconChevronUp: "up", IconChevronDown: "down" }),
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
  phone.swapping = false;
  phone.count = {
    ...COUNTED,
    health: {
      ...COUNTED.health,
      total: 2,
      duplicates: [{ ids: [1, 2] }],
      counts: { ...COUNTED.health.counts, lyrics: { ids: [1], left: [] } },
    },
  };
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
  assert.ok(!labels().includes("0 songs fixed on this device"));
  assert.ok(labels().includes("7 categories clear"));
  assert.ok(!labels().includes("Not Found"));
  const bulk = tree!.root
    .findAllByType("press" as never)
    .find((node) => node.findAllByProps({ children: "Fix 1 song" }).length > 0)!;
  assert.equal(bulk.props.accessibilityState.selected, undefined);
  assert.equal(Object.assign({}, ...bulk.props.style).backgroundColor, "accent");
  const summary = tree!.root
    .findAllByType("press" as never)
    .find((node) => String(node.props.accessibilityLabel).startsWith("Show clear categories"));
  assert.ok(summary);
  act(() => summary!.props.onPress());
  assert.ok(labels().includes("No Cover"));
  assert.ok(labels().includes("Not Found"));
  assert.ok(!labels().includes("0"));
  assert.equal(tree!.root.findAllByType("check" as never).length, 7);
  phone.count = COUNTED;
  act(() => tree!.update(createElement(page.LibraryHealthPage)));
  assert.ok(!headings().includes("Automatic fixes"));
  assert.ok(!headings().includes("Manual decisions"));
  phone.swapping = true;
  act(() => tree!.unmount());
});

test("Duplicates compare two and three copies and selecting a copy only moves the keep choice", () => {
  phone.count = COUNTED;
  for (const [copies, width] of [
    [2, 320],
    [2, 360],
    [3, 320],
  ] as const) {
    phone.width = width;
    phone.copies = copies;
    phone.selected = null;
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(createElement(duplicates.LibraryHealthDuplicates, { group: null }));
    });
    const presses = tree.root.findAllByType("press" as never);
    const choices = presses.filter((node) => node.props.accessibilityRole === "radio");
    assert.equal(choices.length, copies);
    assert.equal(choices.filter((node) => node.props.accessibilityState.checked).length, 1);
    assert.ok(
      choices.every((node) => String(node.props.accessibilityLabel).startsWith("Select the ")),
    );
    assert.equal(new Set(choices.map((c) => c.props.accessibilityLabel)).size, copies);
    assert.match(choices[1]!.props.accessibilityLabel, /128 kbps/);
    const facts = tree.root.findAllByType("words" as never).map((node) => node.props.children);
    assert.ok(facts.includes("Copy"));
    assert.ok(facts.includes("Quality"));
    assert.ok(facts.includes("Favorite"));
    assert.ok(facts.includes("4"));
    assert.ok(facts.includes("Favorites"));
    assert.equal(tree.root.findAllByType("artwork" as never).length, 1);
    const table = tree.root.findAllByType("scroll" as never).find((n) => n.props.horizontal)!;
    assert.equal(table.props.scrollEnabled, copies > 2);
    assert.equal(table.props.contentContainerStyle.width > width - 48, copies > 2);
    const primary = presses.find(
      (n) => n.props.accessibilityRole === "button" && !n.props.accessibilityLabel,
    )!;
    assert.equal(primary.props.accessibilityState.selected, undefined);
    assert.equal(Object.assign({}, ...primary.props.style).backgroundColor, "accent");
    act(() => choices.find((node) => !node.props.accessibilityState.checked)!.props.onPress());
    assert.equal(phone.selected, 2);
    act(() => tree.update(createElement(duplicates.LibraryHealthDuplicates, { group: null })));
    const radios = tree.root
      .findAllByType("press" as never)
      .filter((node) => node.props.accessibilityRole === "radio");
    assert.deepEqual(
      radios.map((node) => node.props.accessibilityState.checked),
      copies === 2 ? [false, true] : [false, true, false],
    );
    act(() => tree.unmount());
  }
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
  const action = () => scroll.findAllByProps({ children: "Fix 1 song" })[0];
  const count = (hasLyrics: boolean) => {
    phone.count = { ...COUNTED, health: libraryHealth([{ ...song, hasLyrics }]) };
    act(() => tree.update(render()));
  };
  assert.ok(scroll.findAllByType("skeletonLine" as never).length > 0);
  count(false);
  assert.equal(scroll.findAllByType("skeletonLine" as never).length, 0);
  assert.ok(action());
  const footer = scroll.find(
    (node) =>
      typeof node.props.onLayout === "function" &&
      node.findAllByProps({ children: "Fix 1 song" }).length > 0,
  );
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
