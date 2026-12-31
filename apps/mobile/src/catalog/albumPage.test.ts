import assert from "node:assert/strict";
import { test } from "node:test";
import type { AlbumRow, AlbumTrackRow } from "@wave/client";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  resetTimedAnimations,
  timedAnimations,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

// A Library album opened from a list that knows it: what the list knew shows on the first frame,
// and Play pressed before the tracks are read plays them once they are (#2577).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));

/** What the stubs read and report: the album the list knew, its page once read, what played. */
const page: {
  move?: (frame: Record<string, number>) => { initialValues: { originY?: number } };
  reduced?: boolean;
  known: unknown;
  detail: unknown;
  played: unknown[];
} = {
  known: undefined,
  detail: undefined,
  played: [],
};
Object.assign(globalThis, { __albumPage: page });

const nothing = (...names: readonly string[]): string =>
  stubModule(names.map((name) => `export const ${name} = () => null;`).join("\n"));
const passing = (...names: readonly string[]): string =>
  stubModule(names.map((name) => `export const ${name} = ({ children }) => children;`).join("\n"));

const [{ AlbumPage }, { useLibraryAlbumPage }] = await loadWithStubs<
  [typeof import("./AlbumPage.tsx"), typeof import("../library/libraryAlbumPage.ts")]
>([import.meta.resolve("./AlbumPage.tsx"), import.meta.resolve("../library/libraryAlbumPage.ts")], {
  ...nativeStubs(),
  "expo-router": stubModule(`
    export const usePathname = () => "/";
    export const useIsFocused = () => true;
    export const useFocusEffect = () => {};
  `),
  "react-native-reanimated": stubModule(`
    export * from "${countingReanimated}";
    export { default } from "${countingReanimated}";
    export const useReducedMotion = () => !!globalThis.__albumPage.reduced;
  `),
  ...iconStubs({ IconCloudOff: "cloud", IconStack2: "stack", IconWifiOff: "wifi" }),
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${core};
    const localisation = { language: "en", strings: catalogueOf("en") };
    export const useLocalisation = () => localisation;
  `),
  // The page's own parts: the list draws its head and foot, the rest their children.
  "@/songs/SongList": stubModule(
    `import {createElement, Fragment} from ${react};
    export const SongList = ({ ListHeaderComponent: head, ListFooterComponent: foot, data, decorateRow, keyExtractor, itemLayoutAnimation }) => {
      globalThis.__albumPage.move = itemLayoutAnimation;
      return createElement(Fragment, null, head, ...data.map((item,index)=>
        createElement(Fragment, {key:keyExtractor(item,index)}, decorateRow(null,item,index))), foot); };`,
  ),
  "@/catalog/PlayShuffle": stubModule(`
    import { createElement } from ${react};
    export const PlayShuffle = props => createElement("play-shuffle", props);
    export const LineWithActions = ({ children }) => children;
    export const HeadActionButton = () => null, LINE_ACTION_ROOM = 44;
  `),
  "@/catalog/Skeletons": nothing(
    "HiddenSkeletonBox",
    "HiddenSkeletonLine",
    "PlayShuffleSkeleton",
    "TrackSkeletons",
  ),
  "@/motion/FlightFade": stubModule("export const FlightFade = ({ children }) => children;"),
  "@/motion/FlightLayer": stubModule(`
    export const FlightEnd = ({ children }) => children;
    export const useFlightProgress = () => ({ get: () => 1 }), useFlightLanded = () => true;
  `),
  "@/motion/flight": stubModule(`
    export const flights = { get: () => new Map(), subscribe: () => () => {} };
    export const settleFlight = () => {}, landFlight = () => {};
  `),
  "@/theme/useThemeColor": stubModule("export const useThemeColor = () => 'white';"),
  "@/motion/pageFlight": stubModule("export const usePageFlight = () => '';"),
  "@/nowPlaying/albumFlight": stubModule(`
    export const albumPageSubject = () => "", useFlownCover = () => undefined;
  `),
  "expo-image": stubModule(`export const Image = "image";`),
  "@/catalog/Artwork": nothing("Artwork"),
  "@/catalog/CoverViewer": nothing("openCoverViewer"),
  "@/components/CompactTitle": stubModule(`
    export const CompactTitleFrame = ({ children }) => children;
    export const CompactTitleHead = CompactTitleFrame, CompactTitleMark = CompactTitleFrame;
    export const useCompactTitleTopList = () => ({ listProps: {} });
  `),
  "@/components/Text": stubModule("export const Text = 'text';"),
  "@/motion/Press": passing("Press"),
  "@/components/EmptyState": nothing("EmptyState"),
  "@/components/ScreenHeader": nothing("ScreenHeader", "useOverlayHeaderHeight"),
  "@/components/TextButton": nothing("TextButton"),
  "@/pageGradient/PageGradient": nothing("PageTopGradient"),
  "@/ytmusic/DownloadGroupControls": nothing("DownloadProgressLine"),
  "@/chrome/chrome": nothing("useChromeInset"),
  "@/library/DiscActions": nothing("openDiscActions"),
  "@/library/dragSelectPreview": nothing("useDragSelectPreview"),
  "@/selection/dragRows": stubModule("export const dragRowsThrough = () => ({});"),
  "@/selection/useDragSelect": nothing("useDragSelect"),
  "@/selection/useListSelection": nothing("useListSelection"),
  "@/songs/mixedSongs": stubModule(`
    export const mixedSongEntry = () => null, openMixedSongActions = () => null;
    export const runMixedSongSwipe = () => null, songSelection = () => ({});
  `),
  "@/playback/actionTargets": nothing("listedTrackItem", "trackItemKey", "tracksTarget"),
  // `usePlayPage` is the app's own, over a player that only notes what it's told to play.
  "@/playback/actions": nothing("playPage"),
  "./actions": stubModule(`
    export const playPage = (songs, startIndex, context, { shuffle }) =>
      globalThis.__albumPage.played.push({ ids: songs.map(song => song.track.id), shuffle });
  `),
  "./Player": stubModule("export const playbackState = {};"),
  "./Queue": stubModule("export const queueState = {}, upNextReshuffles = {};"),
  "./queueTracks": nothing("queuedYtSong", "queueTracks"),
  "./playingIds": stubModule("export const createPlayingIds = () => ({});"),
  "@/lib/screenSight": nothing("useSightedStore", "useSightedSelector"),
  "@/lib/storeSelector": nothing("useStoreSelector"),
  "@/library/LibraryStore": nothing("LibraryStore"),
  "@/library/runtime": stubModule("export const appRuntime = {};"),
  "@/library/libraryChanges": nothing(
    "onDownloadedRecording",
    "onSavedRecordings",
    "onLibraryChange",
  ),
  // The Library, and no YouTube Music.
  "@/library/hooks": stubModule(`
    const links = { artist: null };
    export const useAlbum = () => globalThis.__albumPage.detail;
    export const useLinkRows = () => links;
  `),
  "@/library/routes": stubModule(`
    export const useKnownRow = () => globalThis.__albumPage.known;
    export const useOpenedIntegrated = () => false;
  `),
  "@/library/ArtistChoice": nothing("followArtistLink"),
  "@/lib/screenTiming": stubModule(
    "export const useScreenContent = () => null, useScreenSettled = () => true;",
  ),
  "@/lib/useVisitState": stubModule(`export { useState as useVisitState } from ${react};`),
  "@/ytmusic/albumSection": stubModule(
    "export const useYtAlbumSection = () => ({ view: null, retry: null });",
  ),
  "@/ytmusic/YtSongList": stubModule(`
    const download = { progress: null, group: null, button: null };
    export const useYtAlbumDownloadButton = () => download;
    export const listDownloadAction = () => null;
  `),
});

const album = {
  id: 4,
  title: "Transa",
  albumArtist: "Caetano Veloso",
  albumArtistId: 2,
  albumArtistIds: [2],
  compilation: false,
  year: 1972,
  trackCount: 2,
  durationMs: 7 * 60_000,
  artworkPath: null,
} as unknown as AlbumRow;

const track = (id: number) =>
  ({ id, trackNumber: id, discNumber: 1, durationMs: 210_000 }) as unknown as AlbumTrackRow;

const AlbumScreen = ({ joined = false }: { joined?: boolean }) => {
  const model = useLibraryAlbumPage(album.id);
  if (!joined || !model.songs) return createElement(AlbumPage, { model });
  const [first, ...rest] = model.songs;
  return createElement(AlbumPage, {
    model: {
      ...model,
      songs: [
        first!,
        {
          song: { source: "stream", song: { videoId: "online" } as never },
          number: 2,
          disc: undefined,
          headDisc: undefined,
        },
        ...rest,
      ],
    },
  });
};

const texts = (tree: ReactTestRenderer): unknown[] =>
  tree.root
    .findAll((node) => (node.type as unknown) === "text")
    .map((node) => node.props.children as unknown);

test("a known album shows its facts at once and keeps a Play pressed before its tracks", async () => {
  Object.assign(page, { known: album, detail: undefined, played: [] });
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(AlbumScreen));
  });
  try {
    assert.ok(texts(tree).includes("1972 · 2 songs · 7 min"));
    const [play] = tree.root.findAll((node) => (node.type as unknown) === "play-shuffle");
    assert.ok(play, "Play shows before the tracks are read");
    await act(() => play.props.onPlay());
    assert.deepEqual(page.played, []);

    page.detail = { album, genre: "MPB", tracks: [track(1), track(2)] };
    await act(() => tree.update(createElement(AlbumScreen)));
    assert.deepEqual(page.played, [{ ids: [1, 2], shuffle: false }]);
    assert.ok(texts(tree).includes("MPB · 1972 · 2 songs · 7 min"));
    const moving = () =>
      tree.root.findAll(
        (node) => typeof node.type === "string" && node.props.style?.opacity !== undefined,
      );
    assert.equal(moving().length, 2);
    resetTimedAnimations();
    for (const reduced of [true, false]) {
      page.reduced = reduced;
      await act(() => tree.update(createElement(AlbumScreen)));
    }
    assert.equal(timedAnimations(), 0, "restoring motion never replays an earlier read");
    await act(() => tree.update(createElement(AlbumScreen, { joined: true })));
    assert.equal(moving().length, 1, "existing tracks remain still");
    const frame = {
      currentOriginY: 50,
      targetOriginY: 100,
      currentGlobalOriginY: 300,
      targetGlobalOriginY: 350,
      currentHeight: 50,
      targetHeight: 50,
      windowHeight: 800,
    };
    assert.equal(page.move!(frame).initialValues.originY, 50);
    assert.equal(
      page.move!({ ...frame, currentGlobalOriginY: 900 }).initialValues.originY,
      undefined,
    );
    assert.equal(tree.root.findByType("play-shuffle" as never), play);
    await act(() => tree.update(createElement(AlbumScreen)));
    assert.equal(moving().length, 0);
  } finally {
    await act(() => tree.unmount());
  }
});
