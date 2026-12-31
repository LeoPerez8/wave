import assert from "node:assert/strict";
import { test } from "node:test";
import { libraryHealth, type HealthSong } from "@wave/core";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { twoLineRowHeight } from "../catalog/grid.ts";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));

interface Menu {
  readonly lastEntries: readonly { readonly label: string; readonly onPress: () => void }[];
}
interface Row {
  readonly title: string;
  readonly line: string;
  readonly onLongPress: () => void;
}
/** What the stubs keep: the count shown, the rows drawn, the frames asked for, the menu opened, the font scale and the list's row height. */
interface Scope {
  state: unknown;
  rows: Row[];
  frames: (() => void)[];
  menu: Menu | null;
  left: unknown[];
  fontScale: number;
  rowHeight: number;
}
const SCOPE_KEY = "__waveCoverList";
const scope: Scope = {
  state: null,
  rows: [],
  frames: [],
  menu: null,
  left: [],
  fontScale: 1,
  rowHeight: 0,
};
Object.assign(globalThis, {
  [SCOPE_KEY]: scope,
  requestAnimationFrame: (frame: () => void) => scope.frames.push(frame),
  cancelAnimationFrame: () => {},
});

const passThrough = (name: string) =>
  `export const ${name} = ({ children }) => createElement("view", null, children);`;

const [{ LibraryHealthList }] = await loadWithStubs<[typeof import("./LibraryHealthList.tsx")]>(
  [import.meta.resolve("./LibraryHealthList.tsx")],
  {
    ...nativeStubs(),
    "react-native-worklets": stubModule(
      "export const scheduleOnRN = (run, ...args) => run(...args), scheduleOnUI = scheduleOnRN;",
    ),
    "react-native": stubModule(`
      export const View = "view";
      export const StyleSheet = { hairlineWidth: 1 };
      export const useWindowDimensions = () => ({ width: 400, height: 800, fontScale: globalThis.${SCOPE_KEY}.fontScale });
    `),
    "react-native-safe-area-context": stubModule(`
      export const useSafeAreaInsets = () => ({ bottom: 0 });
    `),
    "@legendapp/list/reanimated": stubModule(`
      import { createElement, Fragment } from ${react};
      // What Legend List draws of the rows it's given: a window of them, not all.
      export const AnimatedLegendList = ({ data, keyExtractor, renderItem, getFixedItemSize, ListHeaderComponent }) => {
        globalThis.${SCOPE_KEY}.rowHeight = getFixedItemSize();
        return createElement("view", null, ListHeaderComponent, data.slice(0, 20).map(item =>
          createElement(Fragment, { key: keyExtractor(item) }, renderItem({ item }))));
      };
    `),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${core};
      const localisation = { language: "en", strings: catalogueOf("en") };
      export const useLocalisation = () => localisation;
      export const currentLocalisation = () => localisation;
    `),
    "@/library/libraryHealth": stubModule(`
      const scope = globalThis.${SCOPE_KEY};
      export const healthCountStore = { get: () => scope.state };
      export const useHealthCount = () => scope.state;
      export const ensureLibraryHealth = () => {};
      export const fixFromHealth = () => {};
      export const undoLeaveAsIs = () => {};
      export const leaveAsIs = (problem, ids) => scope.left.push([problem, ids]);
    `),
    "@/catalog/cards/AlbumCard": stubModule(`
      const scope = globalThis.${SCOPE_KEY};
      export const AlbumCardRow = props => { scope.rows.push(props); return null; };
    `),
    "@/playback/ActionsMenu": stubModule(`
      const scope = globalThis.${SCOPE_KEY};
      export const openAlbumActions = (album, menu) => { scope.menu = menu; };
      export const openTrackActions = () => {};
    `),
    "@/catalog/Hairline": stubModule(`export const Hairline = () => null;`),
    "@/components/Text": stubModule(`export const Text = () => null;`),
    "@/components/TextButton": stubModule(`export const TextButton = () => null;`),
    "@/lib/screenTiming": stubModule(`export const useScreenContent = () => {};`),
    "@/library/routes": stubModule(`
      export const openAlbum = () => {};
      export const prefetchAlbum = () => {};
    `),
    "@/motion/HeldScrollLock": stubModule(`
      import { createElement } from ${react};
      ${passThrough("HeldScrollView")}
      export const heldAnimatedListScroll = () => null;
    `),
    "@/playback/actions": stubModule(`export const playSongs = async () => {};`),
    "@/overlay/alert": stubModule(`export const showError = () => {};`),
    "@/songs/SongList": stubModule(`export const SongList = () => null;`),
    "@/songs/songListSources": stubModule(`export const librarySongEntry = () => null;`),
    "@/lib/screenSight": stubModule(`
      const sight = { visible: () => true, subscribe: () => () => {} };
      export const useScreenSight = () => sight;
    `),
    "./LibraryHealthPage": stubModule(`export const useHealthContext = () => ({ context: null });`),
    "./SettingsPage": stubModule(`
      import { createElement } from ${react};
      export const SECTION_GAP = 40;
      ${passThrough("SettingsEditorScreen")}
    `),
  },
);

const ALBUMS = 1500;

/** [ALBUMS] albums without a cover, two songs each: song ids 2n and 2n + 1 are album n's. */
const songs = Array.from(
  { length: ALBUMS * 2 },
  (_, id): HealthSong =>
    ({
      id,
      albumId: Math.floor(id / 2),
      path: `/music/${id}.mp3`,
      recordingKey: `recording ${id}`,
      thumbPath: null,
      hasLyrics: true,
      genre: "Rock",
      year: 2000,
      trackNo: 1,
    }) as unknown as HealthSong,
);

const album = (id: number) => ({ id, title: `Album ${id}`, albumArtist: "Artist" });

test("No Cover draws a few rows in its first frame, however many albums it lists (#2625)", async () => {
  const health = libraryHealth(songs, new Set());
  assert.equal(health.counts.cover.ids.length, ALBUMS * 2);
  scope.state = {
    status: "ready",
    files: songs,
    health,
    rows: { albums: new Map(Array.from({ length: ALBUMS }, (_, id) => [id, album(id)])) },
  };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(LibraryHealthList, { list: "cover" }));
  });
  try {
    assert.deepEqual(
      scope.rows.map((row) => row.title),
      ["Album 0", "Album 1", "Album 2", "Album 3"],
    );
    // The rest of the screen follows over the next frames, and only what the list's window holds.
    while (scope.frames.length > 0) {
      const frames = scope.frames.splice(0);
      await act(() => {
        for (const frame of frames) frame();
      });
    }
    assert.equal(new Set(scope.rows.map((row) => row.title)).size, 20);

    // A row's menu still ends with Leave as Is, for that album's songs without a cover.
    scope.rows.find((row) => row.title === "Album 3")?.onLongPress();
    const last = scope.menu?.lastEntries.at(-1);
    assert.equal(last?.label, "Leave as Is");
    last?.onPress();
    assert.deepEqual(scope.left, [["cover", [6, 7]]]);
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("No Cover's rows are as tall as an album's row at the font size, and its rule", async () => {
  const health = libraryHealth(songs.slice(0, 2), new Set());
  scope.state = {
    status: "ready",
    files: songs.slice(0, 2),
    health,
    rows: { albums: new Map([[0, album(0)]]) },
  };
  try {
    for (const fontScale of [1, 2]) {
      scope.fontScale = fontScale;
      let renderer: ReactTestRenderer | undefined;
      await act(() => {
        renderer = create(createElement(LibraryHealthList, { list: "cover" }));
      });
      assert.equal(scope.rowHeight, twoLineRowHeight(fontScale) + 1);
      await act(() => renderer?.unmount());
    }
  } finally {
    scope.fontScale = 1;
  }
});
