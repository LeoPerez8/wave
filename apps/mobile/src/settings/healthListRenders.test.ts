import assert from "node:assert/strict";
import { test } from "node:test";
import { healthMark, libraryHealth, type HealthSong } from "@wave/core";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));

interface Menu {
  readonly lastEntries: readonly { readonly label: string; readonly onPress: () => void }[];
}
interface HealthScope {
  state: unknown;
  duplicates: unknown[];
  frames: (() => void)[];
  fontScale: number;
  left: unknown[];
  undo: number[];
  plays: unknown[][];
  menu: Menu | null;
  songRows: { onPlay?: (song: unknown) => void; onMenu?: (song: unknown) => void } | null;
}
const SCOPE_KEY = "__waveHealthList";
const scope: HealthScope = {
  state: null,
  duplicates: [],
  frames: [],
  fontScale: 1,
  left: [],
  undo: [],
  plays: [],
  menu: null,
  songRows: null,
};
Object.assign(globalThis, {
  [SCOPE_KEY]: scope,
  requestAnimationFrame: (frame: () => void) => scope.frames.push(frame),
  cancelAnimationFrame: () => {},
});

const LIST_URL = import.meta.resolve("./LibraryHealthList.tsx");
const DUPLICATES_URL = import.meta.resolve("./LibraryHealthDuplicates.tsx");
const SONGLIST_URL = import.meta.resolve("../songs/SongList.tsx");
const [{ LibraryHealthList }, { LibraryHealthDuplicates }] = await loadWithStubs<
  [
    typeof import("./LibraryHealthList.tsx"),
    typeof import("./LibraryHealthDuplicates.tsx"),
    typeof import("../songs/SongList.tsx"),
  ]
>([LIST_URL, DUPLICATES_URL, SONGLIST_URL], {
  ...nativeStubs(),
  ...iconStubs({ IconCheck: "check", IconDots: "dots" }),
  "react-native": stubModule(`
    export const View = "view";
    export const ScrollView = "scroll";
    export const StyleSheet = { hairlineWidth: 1 };
    export const useWindowDimensions = () => ({ width: 400, height: 800, fontScale: globalThis.${SCOPE_KEY}.fontScale });
  `),
  "react-native-safe-area-context": stubModule(
    `export const useSafeAreaInsets = () => ({ bottom: 0 });`,
  ),
  "react-native-gesture-handler": stubModule(
    `export const GestureDetector = ({ children }) => children;`,
  ),
  "@legendapp/list/react-native": stubModule(`
    import { createElement } from ${react};
    // What Legend List draws of the rows it's given: a window of them, not all.
    export const LegendList = ({ data, keyExtractor, renderItem, ListHeaderComponent, ListFooterComponent }) => {
      const scope = globalThis.${SCOPE_KEY};
      const rows = data.slice(0, 20).map((item, index) =>
        createElement("row", { key: keyExtractor ? keyExtractor(item, index) : index }, renderItem({ item, index })));
      scope.rendered = rows.length;
      return createElement("view", null, ListHeaderComponent, rows, ListFooterComponent);
    };
  `),
  "@legendapp/list/reanimated": stubModule(`export const AnimatedLegendList = () => null;`),
  "@wave/client/artworkUri": stubModule(`export const artworkUri = () => undefined;`),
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
    export const undoLeaveAsIs = (id) => scope.undo.push(id);
    export const leaveAsIs = (problem, ids) => scope.left.push([problem, ids]);
    const view = { resolvingDuplicates: false, kept: new Map() };
    export const useHealthView = () => view;
    export const duplicateChoices = () => scope.duplicates;
    export const keepCopy = () => {};
    export const resolveDuplicates = async () => {};
  `),
  "@/catalog/Artwork": stubModule(`
    import { createElement } from ${react};
    export const Artwork = props => createElement("artwork", props);
  `),
  "@/catalog/cards/AlbumCard": stubModule(`
    const scope = globalThis.${SCOPE_KEY};
    export const AlbumCardRow = props => { scope.albums = (scope.albums ?? 0) + 1; return null; };
  `),
  "@/catalog/Hairline": stubModule(`export const Hairline = () => null;`),
  "@/components/Text": stubModule(`export const Text = "text";`),
  "@/components/TextButton": stubModule(`
    const scope = globalThis.${SCOPE_KEY};
    export const TextButton = props => {
      scope.buttons = [...(scope.buttons ?? []), props];
      return globalThis.__waveHealthCreateElement("textButton", props);
    };
  `),
  "@/components/IconButton": stubModule(`export const IconButton = "iconButton";`),
  "@/motion/Press": stubModule(`export const Press = "press";`),
  "@/motion/HeldScrollLock": stubModule(`
    export const HeldScrollView = "scroll";
    export const heldListScroll = () => null;
    export const heldAnimatedListScroll = () => null;
  `),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#ffffff";`),
  "@/lib/legendListRef": stubModule(`export const useLegendListRef = () => ({ current: null });`),
  "@/lib/screenTiming": stubModule(`export const useScreenContent = () => {};`),
  "@/lib/timingRouter": stubModule(`export const router = { push: () => {}, back: () => {} };`),
  "@/library/routes": stubModule(
    `export const openAlbum = () => {}; export const prefetchAlbum = () => {};`,
  ),
  "@/playback/ActionsMenu": stubModule(`
    const scope = globalThis.${SCOPE_KEY};
    export const openAlbumActions = (_album, menu) => { scope.menu = menu; };
    export const openTrackActions = (_song, menu) => { scope.menu = menu; };
  `),
  "@/playback/actions": stubModule(`
    const scope = globalThis.${SCOPE_KEY};
    export const playSongs = async (songs, index, context) => { scope.plays.push([songs, index, context]); };
  `),
  "@/overlay/alert": stubModule(`export const showError = () => {};`),
  "@/songs/songListSources": stubModule(
    `export const librarySongEntry = (song, state) => ({ source: { kind: "library", song }, state });`,
  ),
  "./BottomAction": stubModule(
    `export const useListBottomRoom = () => 0; export const BottomAction = ({ children }) => children;`,
  ),
  "./LibraryHealthPage": stubModule(`export const useHealthContext = () => ({ context: null });`),
  "./SettingsPage": stubModule(
    `export const SECTION_GAP = 40; export const SettingsEditorScreen = ({ children }) => children;`,
  ),
  "./useSongRows": stubModule(`
    import { createElement } from ${react};
    const scope = globalThis.${SCOPE_KEY};
    export const useSongRows = ({ data, onPlay, onMenu }) => {
      scope.songRows = { onPlay, onMenu };
      return {
        render: (item) => createElement("songRow", { title: item.title }),
        still: () => null,
        model: { shape: () => ({ oneLine: false, recycleType: "librarySong" }), row: () => ({ title: "", accessibilityLabel: "" }) },
        state: {},
        menu: () => {},
        checks: undefined,
      };
    };
  `),
  "./miniPlayerClearance": stubModule(`export const useMiniPlayerClearance = () => ({});`),
  "./rowChecks": stubModule(`export const RowChecksContext = ({ children }) => children;`),
  "./rowInset": stubModule(`export const RowInsetContext = ({ children }) => children;`),
  "@/catalog/AlphabetSpine": stubModule(`export const AlphabetSpine = () => null;`),
  "@/library/SpineHead": stubModule(`export const SpineRow = ({ children }) => children;`),
  "@/perf/perf": stubModule(`export const useRenderCount = () => {};`),
  "@/lib/renderCost": stubModule(`export const useRenderCost = () => {};`),
  "@/selection/selectToHere": stubModule(
    `export const SELECT_TO_HERE = "selectToHere"; export const withSelectToHere = (actions) => actions;`,
  ),
});

Object.assign(globalThis, { __waveHealthCreateElement: createElement });

const FILES = 150;
const base = {
  path: "/music/0.mp3",
  albumId: 0,
  durationMs: 200_000,
  explicit: "clean" as const,
  thumbPath: null,
  albumless: null,
};
const filesFor = (over: Partial<HealthSong> = {}) =>
  Array.from({ length: FILES }, (_, id) => ({
    ...base,
    id,
    path: `/music/${id}.mp3`,
    recordingKey: `recording ${id}`,
    hasLyrics: true,
    genre: "Rock",
    year: 2000,
    trackNumber: id + 1,
    title: `Song ${id}`,
    artist: "Artist",
    album: "Album",
    bitrateKbps: 128,
    sizeBytes: 1000,
    ...over,
  }));

const songRow = (file: ReturnType<typeof filesFor>[number]) => ({
  id: file.id,
  path: file.path,
  title: file.title,
  artist: file.artist,
  album: file.album,
  durationMs: file.durationMs,
  thumbPath: null,
  artworkPath: null,
  titleSort: file.title,
  artistSort: file.artist,
  albumSort: file.album,
  addedAt: 0,
  albumId: file.albumId,
  artistId: 0,
  artistIds: [0],
  discNumber: 1,
  trackNumber: file.trackNumber,
  year: file.year,
  genre: file.genre,
  hasLyrics: file.hasLyrics,
});

const reset = () => {
  scope.frames.length = 0;
  scope.fontScale = 1;
  scope.left.length = 0;
  scope.undo.length = 0;
  scope.plays.length = 0;
  scope.menu = null;
  scope.songRows = null;
  delete (scope as { buttons?: unknown }).buttons;
  delete (scope as { rendered?: unknown }).rendered;
  delete (scope as { albums?: unknown }).albums;
};

const drainFrames = async () => {
  while (scope.frames.length > 0) {
    const frames = scope.frames.splice(0);
    await act(() => {
      for (const frame of frames) frame();
    });
  }
};

const render = async (element: ReturnType<typeof createElement>) => {
  let tree: ReactTestRenderer | undefined;
  await act(() => {
    tree = create(element);
  });
  return tree!;
};

const countType = (tree: ReactTestRenderer, type: string) =>
  tree.root.findAll((node) => (node.type as unknown) === type).length;

test("No Lyrics draws four rows in its first frame and only a window afterwards", async () => {
  reset();
  const files = filesFor({ hasLyrics: false });
  const health = libraryHealth(files, new Set());
  assert.equal(health.counts.lyrics.ids.length, FILES);
  scope.state = {
    status: "ready",
    files,
    health,
    rows: {
      songs: new Map(files.map((file) => [file.id, songRow(file)])),
      albums: new Map(),
      copies: new Map(),
    },
  };
  const tree = await render(createElement(LibraryHealthList, { list: "lyrics" }));
  try {
    assert.equal(scope.songRows !== null, true);
    assert.equal(countType(tree, "songRow"), 4);
    await drainFrames();
    assert.equal(countType(tree, "songRow"), 20);

    // A row's tap and long press still play and open its menu.
    const song = files[0]!;
    act(() => scope.songRows!.onPlay!(songRow(song)));
    assert.equal(scope.plays.length, 1);
    act(() => scope.songRows!.onMenu!(songRow(song)));
    assert.ok(scope.menu?.lastEntries.some((entry) => entry.label === "Leave as Is"));
  } finally {
    await act(() => tree.unmount());
  }
});

test("No Genre draws four rows in its first frame and only a window afterwards", async () => {
  reset();
  const files = filesFor({ genre: null });
  const health = libraryHealth(files, new Set());
  assert.equal(health.counts.genre.ids.length, FILES);
  scope.state = {
    status: "ready",
    files,
    health,
    rows: {
      songs: new Map(files.map((file) => [file.id, songRow(file)])),
      albums: new Map(),
      copies: new Map(),
    },
  };
  const tree = await render(createElement(LibraryHealthList, { list: "genre" }));
  try {
    assert.equal(countType(tree, "songRow"), 4);
    await drainFrames();
    assert.equal(countType(tree, "songRow"), 20);
  } finally {
    await act(() => tree.unmount());
  }
});

test("No Year or Track draws four rows in its first frame and only a window afterwards", async () => {
  reset();
  const files = filesFor({ year: null });
  const health = libraryHealth(files, new Set());
  assert.equal(health.counts.place.ids.length, FILES);
  scope.state = {
    status: "ready",
    files,
    health,
    rows: {
      songs: new Map(files.map((file) => [file.id, songRow(file)])),
      albums: new Map(),
      copies: new Map(),
    },
  };
  const tree = await render(createElement(LibraryHealthList, { list: "place" }));
  try {
    assert.equal(countType(tree, "songRow"), 4);
    await drainFrames();
    assert.equal(countType(tree, "songRow"), 20);
  } finally {
    await act(() => tree.unmount());
  }
});

test("Left as Is draws four rows in its first frame and only a window afterwards", async () => {
  reset();
  const files = filesFor({ hasLyrics: false });
  const marks = new Set(files.map((file) => healthMark("lyrics", file)));
  const health = libraryHealth(files, marks);
  assert.equal(health.counts.lyrics.left.length, FILES);
  scope.state = {
    status: "ready",
    files,
    health,
    rows: {
      songs: new Map(files.map((file) => [file.id, songRow(file)])),
      albums: new Map(),
      copies: new Map(),
    },
  };
  const tree = await render(createElement(LibraryHealthList, { list: "left" }));
  try {
    assert.equal(countType(tree, "textButton"), 4);
    await drainFrames();
    assert.equal(countType(tree, "textButton"), 20);
    const first = tree.root.findAll((node) => (node.type as unknown) === "textButton")[0]!;
    act(() => first.props.onPress());
    assert.equal(scope.undo.length, 1);
  } finally {
    await act(() => tree.unmount());
  }
});

const copy = (id: number) => ({
  id,
  path: `/music/${id}.mp3`,
  bitrateKbps: 320,
  sizeBytes: 10_000_000,
  plays: 0,
  favorite: false,
  playlists: [],
  playlistNames: [],
});
const duplicateGroup = (index: number) => ({
  thumbPath: null,
  title: `Song ${index}`,
  artist: "Artist",
  album: "Album",
  choice: { keep: copy(index * 2), drop: [{ copy: copy(index * 2 + 1) }] },
});

test("Duplicates draws four groups in its first frame and only a window afterwards", async () => {
  reset();
  scope.duplicates = Array.from({ length: FILES }, (_, index) => duplicateGroup(index));
  scope.state = { status: "ready" };
  const tree = await render(createElement(LibraryHealthDuplicates, { group: null }));
  try {
    assert.equal(countType(tree, "artwork"), 4);
    await drainFrames();
    assert.equal(countType(tree, "artwork"), 20);
  } finally {
    await act(() => tree.unmount());
  }
});
