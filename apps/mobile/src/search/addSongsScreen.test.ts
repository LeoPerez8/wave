import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { YtOnlineBlock, YtSection } from "@wave/core";

import type { NativeYtSong } from "../native/waveYtMusic.ts";
import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";

// Add Songs with no song for what's typed (#2640): once its searches settle it says so.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Found {
  /** The Library's songs found, or null while its index is read. */
  readonly library: readonly object[] | null;
  readonly online: {
    readonly section: YtSection<NativeYtSong>;
    readonly searching: boolean;
    readonly block: YtOnlineBlock | null;
  };
}
const state: { found: Found; type: (text: string) => void } = {
  found: undefined as unknown as Found,
  type: () => {},
};
Object.assign(globalThis, { addSongsTest: state });

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const url = import.meta.resolve("../app/library/playlist/[id]/add.tsx");
const [{ default: AddPlaylistSongsScreen }] = await loadWithStubs<
  [typeof import("../app/library/playlist/[id]/add.tsx")]
>([url], {
  ...nativeStubs(),
  ...stubImports([url], /^react$|^@wave\/|^@\/search\/rows$/, {
    "react-native": { View: '"view"' },
    "expo-router": { useLocalSearchParams: '() => ({ id: "4" })' },
    "@/catalog/grid": { CELL: "8", grid: "{ margin: 16 }" },
    "@/localisation/localisation": {
      useLocalisation: `() => ({ language: "en", strings: catalogueOf("en") });
        import { catalogueOf } from ${core}`,
    },
    "react-native-safe-area-context": { useSafeAreaInsets: "() => ({ top: 0 })" },
    "@/chrome/chrome": { useChromeInset: "() => 0" },
    "@/components/Text": { Text: "() => null" },
    "@/components/EmptyState": { EmptyState: '"emptyState"' },
    "@/songs/SongList": { SongList: '"songList"' },
    "@/search/SearchField": {
      SearchField: "({ onChange }) => { globalThis.addSongsTest.type = onChange; return null; }",
    },
    "@/motion/Crossfade": { Crossfade: "({ children }) => children" },
    "@/motion/rowArrivals": { useRowArrivals: "() => ({ decorateRow: (row) => row })" },
    "@/library/hooks": { usePlaylist: "() => undefined" },
    "@/search/searchIndex": {
      useSearchIndex: `() => {
        const { library } = globalThis.addSongsTest.found;
        return library === null ? undefined : {
          index: { search: () => ({
            top: null,
            groups: library.length === 0 ? [] : [{ kind: "song", items: library }],
          }) },
          find: () => null,
          library: { hasSong: () => false, hasArtist: () => false, hasAlbum: () => false },
        };
      }`,
    },
    "@/search/ytMusicSearch": {
      useYtMusicSongsSection: "() => globalThis.addSongsTest.found.online",
    },
    "@/ytmusic/songsInPlace": {
      useSearchDownloads: "() => ({ holding: { held: null }, downloads: new Set() })",
      useHeldYtSectionView: `(section, library) =>
        library === undefined ? null : ytSectionView(section, library);
        import { ytSectionView } from ${core}`,
      useSongsInPlace:
        '(_, songs) => ({ songs: songs.map((song) => ({ source: "stream", song })) })',
    },
  }),
});

/** What the screen shows for "queen", given what its searches [found]. */
const shown = async (found: Found) => {
  state.found = found;
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(AddPlaylistSongsScreen));
  });
  await act(() => state.type("queen"));
  const of = (type: string) => tree.root.findAll((node) => (node.type as unknown) === type)[0];
  const empty = of("emptyState")?.props as { title: string; message: string } | undefined;
  const list = of("songList") !== undefined;
  await act(() => tree.unmount());
  return empty === undefined ? { list } : { title: empty.title, message: empty.message };
};

const HIDDEN: YtSection<NativeYtSong> = { status: "hidden" };
const results = (songs: readonly NativeYtSong[]): YtSection<NativeYtSong> => ({
  status: "results",
  query: "queen",
  by: "user",
  songs,
  artists: [],
  albums: [],
  playlists: [],
});
const online = (section: YtSection<NativeYtSong>, searching = false) => ({
  section,
  searching,
  block: null,
});
const NOTHING = "Nothing in your library matches “queen”.";

test("with nothing found in the Library or online, it says No results", async () => {
  assert.deepEqual(await shown({ library: [], online: online(results([])) }), {
    title: "No results",
    message: `${NOTHING}\nNothing online matches.`,
  });
});

test("with YT Music off, the Library's answer is enough", async () => {
  assert.deepEqual(await shown({ library: [], online: online(HIDDEN) }), {
    title: "No results",
    message: NOTHING,
  });
});

test("offline, it says why only the Library was searched", async () => {
  const offline = { section: HIDDEN, searching: false, block: "offline" as const };
  assert.deepEqual(await shown({ library: [], online: offline }), {
    title: "No results",
    message: `${NOTHING}\nYou're offline, so only your Library shows.`,
  });
});

test("it waits for both searches, and lists what either finds", async () => {
  const song = {
    videoId: "v",
    title: "Queen",
    artists: [],
    album: null,
  } as unknown as NativeYtSong;
  assert.deepEqual(await shown({ library: null, online: online(results([])) }), { list: true });
  assert.deepEqual(await shown({ library: [], online: online(HIDDEN, true) }), { list: true });
  assert.deepEqual(await shown({ library: [], online: online(results([song])) }), { list: true });
});
