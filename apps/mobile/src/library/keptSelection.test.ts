import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, Fragment, useLayoutEffect, type ReactElement, type ReactNode } from "react";
import { act, create } from "react-test-renderer";
import type { AlbumRow, ArtistRow, SongRow } from "@wave/client";
import type { QueueContext } from "@wave/core";

import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";
import type { ActionItems } from "../playback/actionTargets.ts";
import type { MixedItem } from "../playback/mixedItems.ts";
import type { ListSelection } from "../selection/useListSelection.ts";
import type { AlbumCell, ArtistPageSong, ArtistTabsKnown } from "./ArtistTabsList.tsx";

// Items checked before Find, a release-kind pill or the Favorites pill hides them (#2640): the
// header counts them, so the actions take them too.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface ListProps {
  readonly data: readonly { readonly type: string }[];
  readonly selection: ListSelection<unknown>;
  readonly extraData: unknown;
  readonly renderSlot: (props: { item: unknown }) => ReactElement<{
    readonly onChange: (kind: string) => void;
    readonly children: readonly ReactElement<{
      readonly cell: AlbumCell;
      readonly selection: ListSelection<AlbumRow>;
    }>[];
  }>;
}
interface Page {
  /** What the list under test was given last. */
  list: ListProps;
  /** Find's answer: the places it found, or null with no query. */
  found: readonly number[] | null;
  /** The Favorites pill, and the library ids it leaves. */
  pill: { readonly on: boolean };
  readonly artists: readonly ArtistRow[];
  readonly albums: readonly AlbumRow[];
  favorites: readonly unknown[];
}
const album = (id: number) =>
  ({
    id,
    title: `Album ${id}`,
    titleSort: `album ${id}`,
    albumArtist: "Artist",
    albumArtistIds: [id],
    year: 2000 + id,
  }) as unknown as AlbumRow;
const artist = (id: number) =>
  ({ id, name: `Artist ${id}`, sort: `artist ${id}` }) as unknown as ArtistRow;
const page: Page = {
  list: undefined as unknown as ListProps,
  found: null,
  pill: { on: false },
  artists: [artist(1), artist(2)],
  albums: [album(1), album(2)],
  favorites: [],
};
Object.assign(globalThis, { keptSelectionTest: page });

const PAGE = "globalThis.keptSelectionTest";
const at = (path: string) => import.meta.resolve(path);
const urls = [
  at("./ArtistTabsList.tsx"),
  at("./BrowseLists.tsx"),
  at("./AlbumGrid.tsx"),
  at("../selection/useListSelection.ts"),
  at("../songs/mixedSongs.ts"),
];
const nothing = "() => null";
const capture = `(props) => { ${PAGE}.list = props; return null; }`;
const [{ ArtistTabsList }, { ArtistsList, AlbumsList }, selection] = await loadWithStubs<
  [
    typeof import("./ArtistTabsList.tsx"),
    typeof import("./BrowseLists.tsx"),
    typeof import("../selection/selection.ts"),
  ]
>([urls[0]!, urls[1]!, at("../selection/selection.ts")], {
  ...nativeStubs(),
  ...stubImports(
    urls,
    /^react$|^@wave\/|^@\/selection\/(?!useDragSelect)|^\.\/selection$|^@\/songs\/mixedSongs$|^\.\/AlbumGrid$|^@\/playback\/(mixedItems|actionTargets)$/,
    {
      "react-native": {
        View: '"view"',
        useWindowDimensions: "() => ({ width: 400, height: 800, fontScale: 1 })",
      },
      "@/catalog/grid": { CELL: "8", grid: "{ row: 56, margin: 16, gutter: 8 }" },
      "@/songs/SongList": { SongList: capture },
      "@/songs/songRowState": { occurrenceKeys: "() => new Map()" },
      "@legendapp/list/reanimated": { AnimatedLegendList: capture },
      "@/lib/useListScroll": {
        useListScroll: "() => ({ scroll: { get: () => 0 }, listProps: {}, legendProps: {} })",
      },
      "@/motion/PartingRows": {
        PartingRows: "({children})=>children",
        PartingRow: "({children})=>children",
      },
      "@/motion/Crossfade": { Crossfade: "({ children }) => children" },
      "@/catalog/ListSpine": { ListSpine: nothing },
      "@/motion/rowArrivals": {
        useRowArrivals:
          "(() => { const arrivals = { decorateRow: (row) => row, arrivalOf: () => undefined }; return () => arrivals; })()",
      },
      "./ArtistTabSwipe": { ArtistTabSwipe: "({ children }) => children" },
      "./FindInPlaylist": {
        FindFrame: "({ children }) => children",
        useFindInLegendList: `(_, shown) => ({
          shown, found: ${PAGE}.found, query: "", clear: () => {}, openingOffset: 0,
        })`,
      },
      "./sharedQueries": { useLibraryQueryState: '() => "ready"' },
      "./useSpine": { useSpine: "() => ({ show: false, rowInset: 0 })" },
      "./favoritesFilter": { useFavoritesFilter: `() => ${PAGE}.pill` },
      "./LibraryReadFeedback": { ReadList: "({ children }) => children", useWaited: "() => false" },
      "./hooks": {
        useArtists: `() => ${PAGE}.artists`,
        useAlbums: `() => ${PAGE}.albums`,
        useLoadedAlbums: `() => ${PAGE}.albums`,
        useFavoriteEntries: `() => ${PAGE}.favorites`,
      },
      "@/overlay/back": { addScreenBackHandler: "() => () => {}" },
      "@/chrome/chrome": { useChromeInset: "() => 0" },
      "@/lib/useTabScrollToTop": { useTabScrollToTop: nothing },
      "@/lib/screenTiming": { useScreenContent: nothing },
    },
  ),
});

let bar: ActionItems | null = null;
let count: number | null = null;
let all: boolean | null = null;
function Chrome() {
  const target = selection.useSelectedTarget();
  const summary = selection.useSelectionSummary();
  useLayoutEffect(() => {
    bar = target;
    count = summary?.count ?? null;
    all = summary?.all ?? null;
  });
  return null;
}

/** Runs [check] with [screen] and the selection's chrome up; `redraw` draws the screen again. */
const onScreen = async (
  screen: () => ReactNode,
  check: (redraw: () => Promise<void>) => Promise<void>,
) => {
  const both = () => createElement(Fragment, null, screen(), createElement(Chrome));
  let tree!: ReturnType<typeof create>;
  await act(() => {
    tree = create(both());
  });
  try {
    await check(() => act(() => tree.update(both())) as unknown as Promise<void>);
  } finally {
    await act(() => tree.unmount());
    Object.assign(page, { found: null, pill: { on: false }, favorites: [] });
  }
};

const ids = (target: ActionItems | null) =>
  (target?.items ?? []).map((item) => (item as { readonly id: number }).id);

const song = (id: number): ArtistPageSong => ({
  source: "library",
  track: { id, title: `Song ${id}` } as unknown as SongRow,
});
const known: ArtistTabsKnown<ArtistPageSong> = {
  songs: [song(1), song(2), song(3)],
  popularKnown: false,
  settled: true,
  about: null,
  similar: [],
  stats: false,
  inLibrary: { offered: false, rows: [] },
  libraryAlbums: false,
  releases: {
    albums: [{ kind: "library", album: album(1), year: 2001 }],
    singles: [{ kind: "library", album: album(2), year: 2002 }],
    appearsOn: [],
  },
};
const CONTEXT: QueueContext = { kind: "artist", id: "1" };
const NONE: readonly never[] = [];
const target = (items: readonly MixedItem[]): ActionItems =>
  ({
    kind: "mixed",
    items: items.map((item) => ("song" in item.item ? item.item.song : item.item)),
  }) as unknown as ActionItems;
const artistPage = (songsOnly: boolean) => () =>
  createElement(ArtistTabsList<ArtistPageSong>, {
    known,
    head: songsOnly ? null : () => null,
    context: CONTEXT,
    entry: () => assert.fail("no row is drawn"),
    yourAlbums: NONE,
    integrated: false,
    shows: NONE,
    target,
  });
const songRow = (place: number) => page.list.data.filter((item) => item.type === "song")[place];

test("songs checked before Find stay in what the actions take, after the ones it shows", () =>
  onScreen(artistPage(true), async (redraw) => {
    await act(() => page.list.selection.start(songRow(0)));
    page.found = [2];
    await redraw();
    await act(() => page.list.selection.toggle(songRow(0)));
    assert.equal(count, 2);
    assert.deepEqual(ids(bar), [3, 1]);
  }));

test("All under Find checks only what Find shows, unchecking a song it hides", () =>
  onScreen(artistPage(true), async (redraw) => {
    await act(() => page.list.selection.start(songRow(0)));
    page.found = [1, 2];
    await redraw();
    assert.deepEqual(ids(bar), [1]);
    assert.equal(all, false);
    await act(() => selection.selectAllInList());
    assert.equal(count, 2);
    assert.equal(all, true);
    assert.deepEqual(ids(bar), [2, 3]);
  }));

test("a release checked before a kind pill hides it stays in what the actions take", () =>
  onScreen(artistPage(false), async () => {
    const slot = (type: string) =>
      page.list.renderSlot({ item: page.list.data.find((item) => item.type === type) }).props;
    // Home's Discography heading opens the tab the pills are on.
    const heading = page.list.renderSlot({
      item: page.list.data.find((item) => item.type === "releaseShelf"),
    }) as unknown as ReactElement<{ children: ReactElement<{ children: ReactElement }>[] }>;
    const link = heading.props.children[0]!.props.children as ReactElement<{
      onPress: () => void;
    }>;
    await act(() => link.props.onPress());
    // Newest first: the single, then the album.
    const single = slot("covers").children[0]!.props;
    await act(() => single.selection.start((single.cell as { album: AlbumRow }).album));
    await act(() => slot("kinds").onChange("albums"));
    assert.equal(slot("covers").children.length, 1);
    assert.equal(count, 1);
    assert.deepEqual(ids(bar), [2]);
  }));

const selectionOf = () =>
  (page.list.extraData as { readonly selection: ListSelection<ArtistRow | AlbumRow> }).selection;

for (const [name, List, listed] of [
  ["Artists", ArtistsList, page.artists],
  ["Albums", AlbumsList, page.albums],
] as const)
  test(`the Favorites pill in ${name} keeps what it hides in what the actions take`, () =>
    onScreen(
      () => createElement(List, { empty: "" }),
      async (redraw) => {
        await act(() => selectionOf().start(listed[0]!));
        // No favorite at all: the list is empty, and the selection still has its item.
        page.pill = { on: true };
        await redraw();
        assert.equal(page.list.data.length, 0);
        assert.equal(count, 1);
        assert.deepEqual(ids(bar), [1]);
        // The second item is a favorite: All checks it alone.
        page.favorites = [{ source: "library", track: { albumId: 2, artistIds: [2] } }];
        await redraw();
        await act(() => selection.selectAllInList());
        assert.equal(count, 1);
        assert.deepEqual(ids(bar), [2]);
      },
    ));
