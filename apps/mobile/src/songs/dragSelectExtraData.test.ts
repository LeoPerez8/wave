import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { SongRow } from "@wave/client";
import { playlistAbilities, selectionOf, type QueueContext } from "@wave/core";

import type { ArtistPageSong, ArtistTabsKnown } from "../library/ArtistTabsList.tsx";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import type { ActionItems } from "../playback/actionTargets.ts";
import type { ListSelection } from "../selection/useListSelection.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** What a list under test gave Legend List last, and the selection its drag-select steps. */
interface Seen {
  flight?: [string, number, number, (index: number) => number];
  extraData?: { readonly rows: object; readonly extraData: object | undefined };
  selection?: ListSelection<unknown>;
  /** What the artist page gave its list last. */
  list?: ComponentProps<typeof import("./SongList.tsx").SongList<{ readonly type: string }>>;
  /** The places of the songs Find shows, none while its field is empty. */
  found?: number[];
  /** Where the page told the list to scroll. */
  scrolls: object[];
}
const seen: Seen = { scrolls: [] };
Object.assign(globalThis, { dragSelectExtraDataTest: { seen } });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));

/** The modules that run as written: the lists, and all their selection goes through. */
const REAL = {
  playlist: "library/PlaylistItems.tsx",
  artist: "library/ArtistTabsList.tsx",
  rows: "songs/useSongRows.tsx",
  mixed: "songs/mixedSongs.ts",
  list: "selection/useListSelection.ts",
} as const;
const KEPT = new Set([
  "react",
  "@/songs/mixedSongs",
  "@/songs/songRowState",
  "@/selection/useListSelection",
  "@/selection/mixedSelection",
  "@/selection/dragRows",
  "@/playback/mixedItems",
  "@/playback/actionTargets",
  "./selection",
  "./rowChecks",
  "./songListModel",
  "./songRowState",
]);

const at = (path: string) => new URL(`../${path}`, import.meta.url);

/** Every other import of the modules above, each name a function giving null, a constant 8. */
const importStubs = (): Record<string, string> => {
  const names = new Map<string, Set<string>>();
  for (const path of Object.values(REAL)) {
    const source = readFileSync(at(path), "utf8");
    for (const [, clause, from] of source.matchAll(
      /^import (?!type\b)([^;]*?) from "([^"]+)";/gm,
    )) {
      if (KEPT.has(from!) || from!.startsWith("@wave/")) continue;
      const named = names.get(from!) ?? new Set();
      names.set(from!, named);
      const [bare, braces] = clause!.split("{");
      if (/\w/.test(bare!)) named.add("default");
      for (const name of (braces ?? "").replace("}", "").split(","))
        if (name.trim() !== "" && !name.trim().startsWith("type "))
          named.add(name.trim().split(" as ")[0]!);
    }
  }
  return Object.fromEntries(
    [...names].map(([from, all]) => [
      from,
      stubModule(
        [...all]
          .map((name) =>
            name === "default"
              ? "export default () => null;"
              : `export const ${name} = ${/^[A-Z][A-Z_]+$/.test(name) ? "8" : "() => null"};`,
          )
          .join("\n"),
      ),
    ]),
  );
};

const stubs = {
  ...importStubs(),
  "react-native": stubModule(
    `const size = { width: 400, height: 800, fontScale: 1 };
     export const View = "view", useWindowDimensions = () => size;`,
  ),
  "react-native-reanimated": stubModule(
    `export const useAnimatedReaction = () => {}, useReducedMotion = () => false;
     const shared = { set: () => {}, get: () => 0 };
     export const useDerivedValue = () => shared, useSharedValue = () => shared;
     export default { View: "view" };`,
  ),
  "@/localisation/localisation": stubModule(
    `import { catalogueOf } from ${core};
     const localisation = { language: "en", strings: catalogueOf("en") };
     export const useLocalisation = () => localisation, currentLocalisation = () => localisation;`,
  ),
  "@/catalog/grid": stubModule(
    "export const CELL = 4, BODY_LINE = 22, FOOTNOTE_LINE = 18, grid = { row: 56, margin: 16, gutter: 8, stateCell: 32 }, twoLineRowHeight = () => 48;",
  ),
  "@/catalog/rowDrag": stubModule(
    "const none = { drag: null }; export const useDraggedRow = () => {}, useRowDrag = () => none;",
  ),
  "@/catalog/albumOpening": stubModule(
    "const { seen } = globalThis.dragSelectExtraDataTest; export const useFlightRows = (...given) => ((seen.flight = given), {});",
  ),
  "@/catalog/artistHero": stubModule("export const heroPhoto = () => ({ height: 0 });"),
  "@/motion/rowArrivals": stubModule(
    "const none = { decorateRow: (row) => row, arrivalOf: () => undefined }; export const useRowArrivals = () => none;",
  ),
  "@/overlay/back": stubModule("export const addScreenBackHandler = () => () => {};"),
  "@/lib/useListScroll": stubModule(
    "const scrollTo = (to) => globalThis.dragSelectExtraDataTest.seen.scrolls.push(to); const held = { scroll: { get: () => 0 }, scrollRef: { current: { scrollTo } }, listProps: {} }; export const useListScroll = () => held, usePageListOffset = () => null;",
  ),
  "@/lib/screenSight": stubModule(
    "export const useScreenSight = () => ({visible: () => true}), useSightedStore = (_, get) => get();",
  ),
  "@/native/waveNative": stubModule(
    "export const online = () => true, subscribeConnectivity = () => () => {};",
  ),
  "@/playback/PlayHistory": stubModule(
    "const none = new Set(); export const unavailableStreamedVideos = { get: () => none, subscribe: () => () => {} };",
  ),
  "./useRowDirections": stubModule(
    "const none = { directionsOf: () => ({ right: null, left: null }), settings: null, here: null, disliked: null }; export const useRowDirections = () => none;",
  ),
  "./useSpine": stubModule(
    "const none = { show: false }; export const useSpineEntries = () => none;",
  ),
  "./FindInPlaylist": stubModule(
    `import { useMemo } from ${react};
     export const FindFrame = "frame", FindHead = "head", FindField = "field", NoMatch = "none";
     export const entryText = () => null, FIND_FIELD_HEIGHT = 64;
     export const useFindInList = (shown) =>
       useMemo(() => ({ shown, found: null, query: "", clear: () => {}, onFocusChange: () => {}, openingOffset: 0 }), [shown]);
     const { seen } = globalThis.dragSelectExtraDataTest;
     export const useFindInLegendList = (_, shown) => {
       const find = useFindInList(shown), { found = null } = seen;
       return useMemo(() => ({ ...find, found }), [find, found]);
     };`,
  ),
  "./PlaylistRecommendations": stubModule(
    `const none = { end: () => {} };
     export const PlaylistRecommendations = () => null;
     export const suggestionsSectionHeight = () => 8, usePlaylistSuggestionsVisit = () => null;
     export const usePlaylistRecommendationsSelection = () => none;`,
  ),
  "./PlaylistPill": stubModule("export const PlaylistPill = () => null;"),
  "./useGoToSuggestionsPill": stubModule(
    "const none = {}; export const useGoToSuggestionsPill = () => none;",
  ),
  "./ArtistTabSwipe": stubModule("export const ArtistTabSwipe = ({ children }) => children;"),
  "@/selection/useDragSelect": stubModule(
    `const { seen } = globalThis.dragSelectExtraDataTest;
     export const useDragSelect = ({ selection }) => { seen.selection = selection; return undefined; };`,
  ),
  // The list's extraData as `SongList` makes it, over the rows' real state.
  "@/songs/SongList": stubModule(
    `import { useImperativeHandle } from ${react};
     import { useSongRows } from ${JSON.stringify(at(REAL.rows).href)};
     const { seen } = globalThis.dragSelectExtraDataTest;
     export const SongList = (props) => {
       seen.list = props;
       // The Find row starts 200 dp into the tab.
       useImperativeHandle(props.ref, () => ({ getState: () => ({ positionByKey: () => 200 }) }));
       seen.extraData = { rows: useSongRows(props).state, extraData: props.extraData };
       return null;
     };`,
  ),
};

const [{ PlaylistItems }, { ArtistTabsList }, { songSelection }, { selectAllInList }] =
  await loadWithStubs<
    [
      typeof import("../library/PlaylistItems.tsx"),
      typeof import("../library/ArtistTabsList.tsx"),
      typeof import("./mixedSongs.ts"),
      typeof import("../selection/selection.ts"),
    ]
  >(
    [
      at(REAL.playlist).href,
      at(REAL.artist).href,
      at(REAL.mixed).href,
      at("selection/selection.ts").href,
    ],
    stubs,
  );

const song = (id: number) =>
  ({ id, title: `Song ${id}`, artist: "Artist", album: "Album" }) as unknown as SongRow;

const ENTRIES = [1, 2, 3].map((id) => ({
  itemId: id,
  source: "library" as const,
  track: song(id),
}));
const playlist = createElement(PlaylistItems, {
  abilities: playlistAbilities("owned"),
  playlistId: 1,
  context: { kind: "playlist", id: "1" },
  head: null,
  entries: ENTRIES,
  customOrder: true,
  skeletons: null,
  emptyNote: true,
  restLine: null,
  quiet: null,
});

const KNOWN: ArtistTabsKnown<ArtistPageSong> = {
  songs: [1, 2, 3].map((id) => ({ source: "library", track: song(id) })),
  popularKnown: false,
  settled: true,
  about: null,
  similar: [],
  stats: false,
  inLibrary: { offered: false, rows: [] },
  libraryAlbums: false,
};
const CONTEXT: QueueContext = { kind: "artist", id: "1" };
const NONE: readonly never[] = [];
/** No row is drawn here: the list's stub only takes its props. */
const entry = () => assert.fail("no row is drawn");
const target = (): ActionItems => ({ kind: "track", items: [] });
const artist = (head: (() => null) | null, popularFooter: ReactElement | null = null) =>
  createElement(ArtistTabsList<ArtistPageSong>, {
    known: KNOWN,
    head,
    context: CONTEXT,
    entry,
    yourAlbums: NONE,
    integrated: false,
    shows: NONE,
    popularFooter,
    target,
  });

/** A drag-select's step: [checked] as the finger reaches a row. */
const step = (checked: readonly string[], ending?: boolean) =>
  act(() => seen.selection!.set(selectionOf(checked), ending));

for (const [name, element, keys] of [
  ["a playlist", playlist, ["1", "2", "3"]],
  ["an artist's Songs page", artist(null), ["track-1", "track-2", "track-3"]],
] as const)
  test(`a drag-select's step leaves ${name}'s extraData as it was (#2488)`, async () => {
    const first = name === "a playlist" ? ENTRIES[0] : { kind: "track", item: { song: song(1) } };
    let tree: ReactTestRenderer | undefined;
    await act(() => {
      tree = create(element);
    });
    try {
      const idle = seen.extraData!;
      await act(() => seen.selection!.start(first));
      const { rows, extraData } = seen.extraData!;
      const before = seen.selection!;
      assert.equal(before.selecting, true);
      // Entering selection mode is a change every row shows: its check cell.
      assert.notEqual(rows, idle.rows);
      for (const reached of [2, 3]) {
        await step(keys.slice(0, reached));
        assert.notEqual(seen.selection, before);
        assert.equal(seen.extraData!.rows, rows);
        assert.equal(seen.extraData!.extraData, extraData);
      }
      await step([], true);
      assert.equal(seen.selection!.selecting, false);
      assert.notEqual(seen.extraData!.rows, rows);
    } finally {
      await act(() => tree?.unmount());
    }
  });

test("the artist page's covers still hear of each check", async () => {
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(artist(() => null));
  });
  try {
    await act(() => seen.selection!.start({ kind: "track", item: { song: song(1) } }));
    const { extraData } = seen.extraData!;
    await act(() => seen.selection!.set(selectionOf(["track-1", "track-2"])));
    assert.notEqual(seen.extraData!.extraData, extraData);
  } finally {
    await act(() => tree?.unmount());
  }
});

test("Select All takes only the songs Find shows, not the albums over them (#3358)", async () => {
  const known = { ...KNOWN, libraryAlbums: true, inLibrary: { offered: true, rows: KNOWN.songs } };
  const page = () =>
    createElement(ArtistTabsList<ArtistPageSong>, {
      known,
      head: () => null,
      context: CONTEXT,
      entry,
      yourAlbums: [{ kind: "library", album: { id: 9 } }] as never,
      integrated: false,
      shows: NONE,
      target,
    });
  const checked = async (found: number[] | undefined) => {
    seen.found = found;
    let tree: ReactTestRenderer | undefined;
    await act(() => {
      tree = create(page());
    });
    await act(() => seen.selection!.start({ kind: "track", item: { song: song(1) } }));
    await act(() => selectAllInList());
    const all = [1, 2, 3].map((id) =>
      seen.selection!.isChecked({ kind: "track", item: { song: song(id) } }),
    );
    const album = seen.selection!.isChecked({ kind: "album", item: { id: 9 } });
    await act(() => tree?.unmount());
    return [...all, album];
  };
  try {
    assert.deepEqual(await checked(undefined), [true, true, true, true]);
    assert.deepEqual(await checked([1]), [false, true, false, false]);
  } finally {
    delete seen.found;
  }
});

test("an artist's Home gives each slot over its songs the room it takes as it opens (#3358)", async () => {
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(
      createElement(ArtistTabsList<ArtistPageSong>, {
        known: { ...KNOWN, popularKnown: true, libraryAlbums: true },
        head: () => null,
        context: CONTEXT,
        entry,
        yourAlbums: NONE,
        integrated: false,
        shows: NONE,
        target,
      }),
    );
  });
  const [, , count, heightOf] = seen.flight!;
  const heights = Array.from({ length: count }, (_, index) => heightOf(index));
  await act(() => tree?.unmount());
  // In Library, then Songs with Find: a slot counted as nothing would mount rows too many.
  assert.ok(heights[0]! > 40 && heights[2]! > 64, String(heights));
  assert.deepEqual(heights.slice(3), [48, 48, 48]);
});

test("the artist page's quiet line is its list's last row, not a footer drawn a commit before the rows (#3358)", async () => {
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(artist(() => null, createElement("quiet")));
  });
  try {
    assert.deepEqual(
      seen.list!.data!.map(({ type }) => type),
      ["find", "song", "song", "song", "footer"],
    );
    assert.equal(seen.list!.ListFooterComponent, undefined);
  } finally {
    await act(() => tree?.unmount());
  }
});

test("focusing Find in artist brings its row under the pinned tabs, with room to stay there (#3358)", async () => {
  Object.assign(globalThis, { requestAnimationFrame: (run: () => void) => run() });
  seen.scrolls = [];
  let tree: ReactTestRenderer | undefined;
  let row: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(artist(() => null));
  });
  try {
    const head = seen.list!.ListHeaderComponent as ReactElement<{
      children: ReactElement<{ onLayout?: (event: object) => void }>[];
    }>;
    const bar = head.props.children.find((child) => child?.props?.onLayout !== undefined)!;
    await act(() => bar.props.onLayout!({ nativeEvent: { layout: { y: 400 } } }));
    const slot = seen.list!.renderSlot as unknown as (slot: object) => ReactNode;
    await act(() => {
      row = create(slot({ item: { type: "find" } }) as ReactElement);
    });
    const field = row!.root.findByType("field" as never);
    await act(() => field.props.find.onFocusChange(true));
    assert.deepEqual(seen.scrolls, [{ y: 600, animated: true }]);
    assert.deepEqual(
      (seen.list!.contentContainerStyle as { minHeight?: number }).minHeight,
      600 + 800,
      "as tall as a screen under it, however few songs are found",
    );
    await act(() => field.props.find.onFocusChange(false));
    assert.equal(seen.scrolls.length, 1);
  } finally {
    await act(() => row?.unmount());
    await act(() => tree?.unmount());
    Object.assign(globalThis, { requestAnimationFrame: undefined });
  }
});

const rowItem = (row: string) => (row === "head" ? null : row);

test("an album's or Search's selection keeps one checkable as its checks change", () => {
  const selecting = (checked: string) =>
    songSelection(
      { selecting: true, isChecked: (row) => row === checked, toggle: () => {}, start: () => {} },
      rowItem,
    );
  const [before, after] = [selecting("a"), selecting("b")];
  assert.equal(before.checkable, after.checkable);
  assert.deepEqual(["head", "a"].map(after.checkable!), [false, true]);
  assert.deepEqual(["head", "a", "b"].map(after.isChecked), [false, false, true]);
});
