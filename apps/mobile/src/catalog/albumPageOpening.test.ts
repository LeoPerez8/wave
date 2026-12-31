import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createElement, Fragment, Profiler, type ComponentProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { drawnStyle, flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import {
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubImports,
  stubModule,
} from "../perf/renderHarness.ts";

// What opening an album costs from the tap to its rest (#3358): the real page, list, landing and
// flight. Rows, pictures and what reads the app's state are stand-ins.

const opening = {
  params: {} as { flight?: string },
  mounted: 0,
  settled: false,
  following: new Set<() => void>(),
  frames: new Map<number, () => void>(),
};
let asked = 0;
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  __albumOpening: opening,
  requestAnimationFrame: (run: () => void) => (opening.frames.set(++asked, run), asked),
  cancelAnimationFrame: (id: number) => opening.frames.delete(id),
});

const react = JSON.stringify(import.meta.resolve("react"));
const none = "() => new Set()";
const nothing = "() => null";
const children = "({ children }) => children";
const phoneText = nativeStubs()["@/native/drawnTextSizes"]!;
const urls = [
  "../songs/SongList.tsx",
  "../songs/useSongRows.tsx",
  "./AlbumPage.tsx",
  "./AlbumBackCover.tsx",
].map((path) => new URL(path, import.meta.url).href);

const [{ AlbumPage }, { FlightLayer }, flight, { startPageFlight }, { albumFlight }] =
  await loadWithStubs<
    [
      typeof import("./AlbumPage.tsx"),
      typeof import("../motion/FlightLayer.tsx"),
      typeof import("../motion/flight.ts"),
      typeof import("../motion/pageFlight.ts"),
      typeof import("../nowPlaying/albumFlight.ts"),
    ]
  >(
    [
      import.meta.resolve("./AlbumPage.tsx"),
      import.meta.resolve("../motion/FlightLayer.tsx"),
      import.meta.resolve("../motion/flight.ts"),
      import.meta.resolve("../motion/pageFlight.ts"),
      import.meta.resolve("../nowPlaying/albumFlight.ts"),
    ],
    {
      ...nativeStubs(),
      ...stubImports(
        urls,
        /^react$|^@wave\/|^\.\/|^@\/(songs|catalog)\/(SongList|grid|albumLanding|albumOpening|AlbumBackCover|AlbumPage|footSwap|mixedSongs|songListSources)$|^@\/motion\/|^@\/nowPlaying\/albumFlight$|^@\/selection\/dragRows$|^@\/localisation\/|^@\/components\/textVariants$|^@\/native\/drawnTextSizes$/,
        {
          "react-native-gesture-handler": { GestureDetector: children },
          "@/library/SpineHead": { SpineRow: children },
          "@/library/favorites": { useFavoriteIds: none, useFavoriteWithoutFileVideos: none },
          "@/lib/screenSight": { useSightedStore: "(_, get) => get()" },
          "@/playback/hooks": {
            useCurrentPlayingIds: none,
            usePlayPage: "() => () => {}",
          },
          "@/playback/PlayHistory": { unavailableStreamedVideos: "{ get: () => new Set() }" },
          "@/native/waveNative": { online: "() => true" },
          "@/ytmusic/YtDownloads": { useSongListDownloads: "() => ({ jobs: [] })" },
          "@/ytmusic/YtSongList": { listDownloadAction: nothing },
          "@/ytmusic/DownloadGroupControls": { DownloadProgressLine: nothing },
          "@/theme/useThemeColor": { useThemeColor: "() => '#eee'" },
          "@/components/Text": { Text: '"text"' },
          "@/catalog/Artwork": { Artwork: '"artwork"' },
          "@/catalog/CoverViewer": { openCoverViewer: "() => {}" },
          "@/catalog/PlayShuffle": {
            PlayShuffle: '"play"',
            LineWithActions: children,
            HeadActionButton: nothing,
            LINE_ACTION_ROOM: "44",
          },
          "@/catalog/Skeletons": {
            TrackSkeletons: '"skeletons"',
            HiddenSkeletonBox: nothing,
            HiddenSkeletonLine: nothing,
            PlayShuffleSkeleton: nothing,
          },
          "@/chrome/chrome": { useChromeInset: "() => 0" },
          "@/components/CompactTitle": {
            CompactTitleFrame: children,
            CompactTitleHead: children,
            CompactTitleMark: children,
            useCompactTitleTopList: "() => ({ listProps: {} })",
          },
          "@/components/titleMenu": { TITLE_CONTROL: "44" },
          "@/pageGradient/PageGradient": { PageTopGradient: nothing },
          "@/lib/legendListRef": { useLegendListRef: "() => ({ current: null })" },
          "@/library/dragSelectPreview": { useDragSelectPreview: "() => {}" },
          "@/selection/useDragSelect": { useDragSelect: "() => undefined" },
          "@/selection/useListSelection": { useListSelection: "() => undefined" },
          "@/selection/selectToHere": { withSelectToHere: "(actions) => actions" },
          "@/lib/renderCost": { useRenderCost: "() => {}" },
          "@/perf/perf": { useRenderCount: "() => {}" },
          "@/catalog/ListSpine": { ListSpine: nothing },
          "@/lib/interactionCounts": { countInteraction: "() => {}" },
        },
      ),
      ...flightStubs,
      "@/native/drawnTextSizes": phoneText,
      "react-native-reanimated": stubModule(`
        export { FadeIn, FadeOut, FadeInDown, Keyframe, LinearTransition, ReduceMotion, useReducedMotion, withDelay } from "${countingReanimated}";
        export { useSharedValue, useAnimatedStyle, makeMutable, withTiming, Easing, interpolate, interpolateColor, LayoutAnimationConfig, createAnimatedComponent, default } from "${flightStubs["react-native-reanimated"]}";
      `),
      "@/motion/motionDuration": flightStubs["./motionDuration"]!,
      "@/motion/Press": stubModule(`export const Press = "press";`),
      "@/motion/ArtworkOpeningView": stubModule(`export const ArtworkOpeningView = ${children};`),
      "@/motion/HeldScrollLock": stubModule(
        "export const heldListScroll = null, heldAnimatedListScroll = null;",
      ),
      "@/components/ScreenHeader": stubModule(
        "export const ScreenHeader = () => null, useOverlayHeaderHeight = () => 80;",
      ),
      "@/lib/screenTiming": stubModule(`
        import { useSyncExternalStore } from ${react};
        const opening = globalThis.__albumOpening;
        const follow = (run) => (opening.following.add(run), () => opening.following.delete(run));
        export const useScreenSettled = () => useSyncExternalStore(follow, () => opening.settled);
      `),
      "./useRowDirections": stubModule(`
        const none = { right: null, left: null };
        const directions = { directionsOf: () => none, playDirectionsOf: () => none };
        export const useRowDirections = () => directions;
      `),
      "./miniPlayerClearance": stubModule("export const useMiniPlayerClearance = () => ({});"),
      "./useTurnTaps": stubModule(
        "export const useFingerLift = () => ({}); export const useTurnTaps = () => ({});",
      ),
      "./useRowMotion": stubModule(`
        export const useRowMotion = (rows) => ({ rows, wrap, turned: (key) => key });
        const wrap = (row) => row;
      `),
      "./SongRow": stubModule(`
        import { createElement, memo, useEffect } from ${react};
        export const SongRow = memo(function SongRow({ title }) {
          useEffect(() => void globalThis.__albumOpening.mounted++, []);
          return createElement("songrow", { title });
        });
      `),
      "@/songs/mixedSongs": stubModule(`
        const selection = { selecting: false, start: () => {}, toggle: () => {}, isChecked: () => false };
        export const mixedSongEntry = (song, state) => ({
          source: { kind: song.source === "library" ? "library" : "ytMusic", song: song.track ?? song.song },
          state,
          gated: false,
        });
        export const openMixedSongActions = () => {}, runMixedSongSwipe = () => {}, songSelection = () => selection;
      `),
      "@/playback/actionTargets": stubModule(
        "export const listedTrackItem = (song) => song, trackItemKey = () => '', tracksTarget = () => null;",
      ),
      // Every row it is given is drawn: how many that is, is the page's to decide while it opens.
      "@legendapp/list/react-native": stubModule("export const LegendList = null;"),
      "@legendapp/list/reanimated": stubModule(`
        import { createElement, Fragment } from ${react};
        export const AnimatedLegendList = (props) => {
          const { data, renderItem, ListHeaderComponent, ListFooterComponent, keyExtractor } = props;
          return createElement("list", { onScrollBeginDrag: props.onScrollBeginDrag }, ListHeaderComponent,
            data.map((item, index) =>
              createElement(Fragment, { key: keyExtractor(item, index) }, renderItem({ item, index }))),
            ListFooterComponent);
        };
      `),
      "expo-router": stubModule(`
        export const useLocalSearchParams = () => globalThis.__albumOpening.params;
        export const useFocusEffect = () => {}, useNavigation = () => ({}), usePathname = () => "/";
      `),
      ...iconStubs({ IconDots: "dots", IconStack2: "stack" }),
    },
  );
const { flights, endFlight } = flight;

type Model = ComponentProps<typeof AlbumPage>["model"];
type Kind = "library" | "stream";
/** The kinds of album page there are, over made-up songs. */
const model = (kind: Kind, count: number): Model =>
  ({
    status: "loaded",
    head: {
      title: "Made Up",
      artworkUri: "file:///cover",
      artist: { name: "Harbor", accessibilityLabel: "Harbor", onPress: null },
    },
    cover: null,
    info: "1999",
    credit: undefined,
    songs: Array.from({ length: count }, (_, index) => ({
      number: index + 1,
      disc: 1,
      headDisc: undefined,
      song:
        kind === "library"
          ? {
              source: "library",
              track: { id: index + 1, title: `Song ${index}`, artist: "Harbor", durationMs: 1e5 },
            }
          : {
              source: "stream",
              song: { videoId: `v${index}`, title: `Song ${index}`, artists: ["Harbor"] },
            },
    })),
    reading: false,
    quiet: null,
    context: { kind: kind === "library" ? "album" : "ytAlbum", id: "4" },
    download: { progress: null, group: null, button: null },
  }) as unknown as Model;

let tree: ReactTestRenderer | undefined;
let commits = 0;
/** The commits and the rows mounted since it was last asked. */
const since = () => {
  const done = { commits, rows: opening.mounted };
  commits = 0;
  opening.mounted = 0;
  return done;
};
const mount = async (shown: Model) => {
  const page = createElement(
    Fragment,
    null,
    createElement(FlightLayer),
    createElement(
      Profiler,
      { id: "page", onRender: () => void commits++ },
      createElement(AlbumPage, { model: shown }),
    ),
  );
  await act(async () => {
    tree = create(page, {
      createNodeMock: () => viewAt(() => ({ left: 24, top: 96, right: 127, bottom: 199 })),
    });
  });
};
const frame = () =>
  act(async () => {
    const due = [...opening.frames.values()];
    opening.frames.clear();
    for (const run of due) run();
  });
const frames = async (count: number) => {
  for (let index = 0; index < count; index++) await frame();
};
const settle = () =>
  act(async () => {
    opening.settled = true;
    for (const run of opening.following) run();
  });
/** The tap on the album's name in the player. */
const fly = () => {
  const at = { left: 24, top: 120, right: 360, bottom: 456 };
  const key = startPageFlight(
    "playingAlbum",
    {
      ms: 720,
      parts: { cover: { draw: { image: "file:///cover" }, from: { at } } },
      onEnd: () => endFlight(albumFlight.get()),
    },
    "cover",
  )!;
  albumFlight.set(key);
  opening.params = { flight: key };
  return key;
};
const drawn = () =>
  act(async () => {
    for (const image of tree!.root.findAll((node) => (node.type as unknown) === "image"))
      image.props.onLoad?.();
  });
const pass = (ms: number) =>
  act(async () => {
    for (const step of Array.from(phone.running.values())) step(ms);
  });
const rowOpacities = () =>
  tree!.root
    .findAll((node) => (node.type as unknown) === "songrow")
    .map((row) => {
      for (let at = row.parent; at !== null; at = at.parent) {
        const value = [(at.props as { style?: unknown } | null)?.style]
          .flat(4)
          .map((style) => (style as { opacity?: unknown } | undefined)?.opacity)
          .find((opacity) => typeof opacity === "object" && opacity !== null);
        if (value !== undefined) return (value as { get: () => number }).get();
      }
      return 1;
    });

beforeEach(() => {
  Object.assign(phone, { scale: 1, reach: 0 });
  phone.running.clear();
  Object.assign(opening, { params: {}, mounted: 0, settled: false });
  opening.frames.clear();
  commits = 0;
});
afterEach(async () => {
  await act(async () => {
    tree?.unmount();
    for (const key of flights.get().keys()) endFlight(key);
  });
});

/** An 800 dp window has room for no more 48 dp rows than these under the album's head. */
const SCREEN = 13;

for (const kind of ["library", "stream"] as const) {
  test(`a card opens a long ${kind} album with four rows, then the screen's, and the rest at rest`, async () => {
    await mount(model(kind, 120));
    assert.deepEqual(since(), { commits: 1, rows: 4 });
    await frames(6);
    const { rows } = since();
    assert.ok(rows > 0 && 4 + rows <= SCREEN, `${4 + rows} rows while it opens`);
    await frames(6);
    assert.deepEqual(since(), { commits: 0, rows: 0 }, "nothing below the screen until it rests");
    await settle();
    await frames(2);
    assert.equal(4 + rows + since().rows, 120, "at rest the list has every row");
  });

  test(`from the player a long ${kind} album renders nothing while its flight moves`, async () => {
    const key = fly();
    await mount(model(kind, 120));
    const { rows } = since();
    assert.ok(rows > 4 && rows <= SCREEN, `${rows} rows come with the page`);
    await drawn();
    assert.equal(flights.get().get(key)?.stage, "flying");
    since();
    await frames(6);
    await pass(360);
    await frames(6);
    assert.deepEqual(since(), { commits: 0, rows: 0 });
    await pass(360);
    await settle();
    await frames(2);
    assert.equal(rows + since().rows, 120);
  });
}

test("from the player the page's words come once its ground covers the screen under it", async () => {
  fly();
  await mount(model("library", 3));
  const words = () => {
    let view = tree!.root.find((node) => (node.type as unknown) === "list").parent;
    while (view && drawnStyle(view.props["style"])["flex"] !== 1) view = view.parent;
    return drawnStyle(view?.props["style"])["opacity"];
  };
  await drawn();
  await pass(300);
  assert.equal(words(), 0);
  await pass(330);
  assert.equal(words(), 1, "there before the cover lands");
});

test("the rows that follow the first four come in one short fade", async () => {
  await mount(model("library", 120));
  assert.deepEqual(rowOpacities(), [1, 1, 1, 1]);
  await frame();
  assert.ok(rowOpacities().slice(4).length > 0);
  assert.ok(
    rowOpacities()
      .slice(4)
      .every((opacity) => opacity === 0),
    "out of sight until the last of them is there",
  );
  await frames(4);
  await pass(1000);
  assert.ok(rowOpacities().every((opacity) => opacity === 1));
});

test("a finger that scrolls the opening page gets every row, all in sight", async () => {
  await mount(model("library", 120));
  since();
  const list = tree!.root.find((node) => (node.type as unknown) === "list");
  await act(async () => list.props["onScrollBeginDrag"]());
  await frames(8);
  await pass(1000);
  assert.equal(4 + since().rows, 120);
  assert.ok(rowOpacities().every((opacity) => opacity === 1));
});

test("a short album has all its rows in its first commit", async () => {
  await mount(model("library", 3));
  assert.deepEqual(since(), { commits: 1, rows: 3 });
  await settle();
  await frames(3);
  assert.equal(since().rows, 0);
});
