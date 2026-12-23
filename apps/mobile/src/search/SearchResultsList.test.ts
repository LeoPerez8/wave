import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

const seen = { renders: 0, renderSlot: null, selection: null, slotSize: null, fontScale: 1 };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __searchList: seen });
const [{ SearchResultsList }] = await loadWithStubs<[typeof import("./SearchResultsList.tsx")]>(
  [import.meta.resolve("./SearchResultsList.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(`
      export const View = "view";
      export const useWindowDimensions = () => ({ fontScale: globalThis.__searchList.fontScale });
    `),
    "@/localisation/localisation": stubModule(
      'const strings = {}; export const useLocalisation = () => ({ strings, language: "en" });',
    ),
    "@/catalog/cards/AlbumCard": stubModule("export const AlbumCardRow = null;"),
    "@/catalog/cards/ArtistCard": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const ArtistCardRow = props => {
        globalThis.__searchList.renders++;
        return createElement("artist", props);
      };
    `),
    "@/catalog/cards/PlaylistCard": stubModule("export const PlaylistCardRow = null;"),
    "@/catalog/CatalogLine": stubModule('export const CatalogLine = "catalog", SECTION_HEAD = 64;'),
    "@/catalog/grid": stubModule(
      "export const CELL = 8, grid = { row: 64, margin: 16 }, LEAD_INSET = 5, lyricRowHeight = scale => 72 * scale;",
    ),
    "@/catalog/NameRow": stubModule("export const NameRow = null;"),
    "@/catalog/Skeletons": stubModule("export const TrackSkeletons = null, SKELETON_ROWS = 3;"),
    "@/chrome/chrome": stubModule("export const useChromeInset = () => 0;"),
    "@/components/Text": stubModule("export const Text = null;"),
    "@/components/TextButton": stubModule("export const TextButton = null;"),
    "@/sync/WaveSignInButton": stubModule("export const WaveSignInButton = null;"),
    "@/playback/actionTargets": stubModule("export const listedTrackItem = null;"),
    "@/library/LibraryAlbumCard": stubModule("export const LibraryAlbumCardRow = null;"),
    "@/playback/ActionsMenu": stubModule(
      "export const openAlbumActions = null, openArtistActions = null, openGenreActions = null, openPlaylistActions = null;",
    ),
    "./LyricResultRows": stubModule(
      "export const GeniusLyricResultRow = null, LyricResultRow = null;",
    ),
    "./playFromLyricLine": stubModule("export const playFromLyricLine = null;"),
    "./resultTap": stubModule(
      "export const songOf = null, ytAlbumHead = null, tapResultRow = (_, actions) => actions.onOpen();",
    ),
    "@/ytmusic/YtAlbumActions": stubModule("export const openYtAlbumActions = null;"),
    "@/ytmusic/YtArtistActions": stubModule("export const openYtArtistActions = null;"),
    "@/songs/mixedSongs": stubModule(
      "export const mixedSongEntry = null, openMixedSongActions = null, runMixedSongSwipe = null, songSelection = source => ({...source});",
    ),
    "@/songs/SongList": stubModule(`
      export const SongList = ({ renderSlot, data, selection, slotSize }) => {
        Object.assign(globalThis.__searchList, { renderSlot, selection, slotSize });
        return renderSlot({ item: data[0] });
      };
    `),
  },
);

const ignore = () => {};

test("a recycled artist ignores unrelated arrivals and taps use the latest query", () => {
  const opened: string[] = [];
  const hit = { kind: "artist", name: "Ana", artist: { id: 1 } };
  let tree: ReactTestRenderer | undefined;
  const draw = (query: string, selecting = false) => {
    const props = {
      rows: [{ type: "hit", key: "artist", hit, top: true, artistSongs: null }],
      onOpen: () => opened.push(query),
      onGeniusHit: ignore,
      onShowAll: ignore,
      onShowAllLyrics: ignore,
      onRetryGenius: () => {},
      pendingGeniusHit: null,
      integrated: false,
      selection: { selecting, selection: null, start: () => {}, toggle: ignore, isChecked: ignore },
    } as unknown as ComponentProps<typeof SearchResultsList>;
    act(() => {
      const element = createElement(SearchResultsList, props);
      if (tree) tree.update(element);
      else tree = create(element);
    });
  };
  try {
    draw("a");
    const { renderSlot, selection } = seen;
    draw("an");
    assert.equal(seen.renders, 1);
    assert.equal(seen.renderSlot, renderSlot);
    assert.equal(seen.selection, selection);
    tree!.root.findByType("artist" as never).props.onPress();
    draw("ana", true);
    assert.equal(seen.renders, 2);
    tree!.root.findByType("artist" as never).props.onPress();
    assert.deepEqual(opened, ["an"]);
  } finally {
    act(() => tree?.unmount());
  }
});

test("lyric rows take their height at the current font scale; other rows keep theirs (#2400)", () => {
  const props = {
    rows: [{ type: "hit", key: "artist", hit: { kind: "artist", name: "Ana", artist: { id: 1 } } }],
    onOpen: ignore,
    onGeniusHit: ignore,
    onShowAll: ignore,
    onShowAllLyrics: ignore,
    onRetryGenius: ignore,
    pendingGeniusHit: null,
    integrated: false,
    selection: {
      selecting: false,
      selection: null,
      start: ignore,
      toggle: ignore,
      isChecked: ignore,
    },
  } as unknown as ComponentProps<typeof SearchResultsList>;
  const sizeOf = (type: string) =>
    (seen.slotSize as unknown as (row: { type: string }) => number | undefined)({ type });
  for (const scale of [1, 2]) {
    seen.fontScale = scale;
    let tree: ReactTestRenderer | undefined;
    try {
      act(() => {
        tree = create(createElement(SearchResultsList, props));
      });
      assert.equal(sizeOf("lyric"), 72 * scale);
      assert.equal(sizeOf("geniusLyric"), 72 * scale);
      assert.equal(sizeOf("more"), 48);
    } finally {
      seen.fontScale = 1;
      act(() => tree?.unmount());
    }
  }
});

test("a head already on screen moves closer once the lead song is above it (#2675)", () => {
  const heading = { type: "heading", key: "heading:album", label: "Albums" };
  let tree: ReactTestRenderer | undefined;
  const heightOf = (row: object) => {
    const props = {
      rows: [row],
      onOpen: ignore,
      onGeniusHit: ignore,
      onShowAll: ignore,
      onShowAllLyrics: ignore,
      onRetryGenius: ignore,
      pendingGeniusHit: null,
      integrated: false,
      selection: { selecting: false, selection: null, start: ignore, toggle: ignore },
    } as unknown as ComponentProps<typeof SearchResultsList>;
    act(() => {
      const element = createElement(SearchResultsList, props);
      if (tree) tree.update(element);
      else tree = create(element);
    });
    const drawn = tree!.root.findByProps({ className: "justify-end" }).props.style.height;
    assert.equal((seen.slotSize as unknown as (row: object) => number)(row), drawn);
    return drawn;
  };
  try {
    assert.deepEqual([heightOf(heading), heightOf({ ...heading, underLead: true })], [64, 51]);
    assert.equal(heightOf(heading), 64);
  } finally {
    act(() => tree?.unmount());
  }
});
