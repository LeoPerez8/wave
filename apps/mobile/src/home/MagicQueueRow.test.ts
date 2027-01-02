import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { DiscoverMixesSection, MagicQueueSeed, YtAlbumSong } from "@wave/core";
import type { PlayableSongRow } from "@wave/client";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import { twoLineRowHeight } from "../catalog/grid.ts";
import { itemActionStubs } from "../perf/itemActionStubs.ts";
import type { MagicQueueSection } from "./magicQueueSection.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const HARNESS = "__magicQueueRowTest";
const shared = `globalThis.${HARNESS}`;
const reactModule = JSON.stringify(import.meta.resolve("react"));

const librarySong = (id: number, title: string): PlayableSongRow =>
  ({
    id,
    title,
    artist: `Artist ${id}`,
    album: `Album ${id}`,
    thumbPath: null,
    artworkPath: null,
    fileUri: `file:///music/${id}.mp3`,
  }) as unknown as PlayableSongRow;

const streamSong = (videoId: string, title: string): YtAlbumSong => ({
  videoId,
  title,
  artists: [`Stream Artist ${videoId}`],
  album: `Stream Album ${videoId}`,
  albumId: null,
  durationMs: 180_000,
  artworkUrl: null,
  explicit: false,
});

const makePage = (pageIndex: number, prefix = "p"): readonly MagicQueueSeed<PlayableSongRow>[] =>
  Array.from({ length: 9 }, (_, slot) =>
    slot % 2 === 0
      ? {
          source: "library" as const,
          song: librarySong(pageIndex * 100 + slot, `${prefix}${pageIndex}-lib-${slot}`),
        }
      : {
          source: "stream" as const,
          song: streamSong(`${prefix}${pageIndex}-yt-${slot}`, `${prefix}${pageIndex}-yt-${slot}`),
        },
  );

const personalPlaylists = (count: number) =>
  Array.from({ length: count }, (_, id) => ({
    id,
    name: "Playlist " + id,
    trackCount: 2,
    thumbPaths: [],
  }));

interface Harness {
  sections: string[];
  playlists: ReturnType<typeof personalPlaylists>;
  ytMusic: boolean;
  openedPlaylist?: number;
  playlistMenu?: { id: number; onSelect: () => void };
  smart?: unknown;
  followed?: unknown[];
  releaseList?: { id: string; songs: unknown[]; paths: string[] };
  followedMenu?: unknown[];
  openedSmart?: string;
  ranking?: unknown;
  firstSources?: string[];
  route?: string;
  stats?: [string, string];
  openedMix?: string;
  mixMenu?: { id: string; onSelect: () => void };
  community?: {
    read: (target: unknown) => unknown[];
    save: (name: string, songs: unknown[]) => { name: string };
    download: (action: string, songs: unknown[], inLibrary: unknown, origin: unknown) => void;
    toast: (message: string) => void;
    queue: (songs: unknown[], where: string) => void;
    picker: (request: { songs: () => Promise<unknown[]> }) => void;
  };
  sheet?: { sheet: boolean; render: (close: () => void) => React.ReactElement };
  width: number;
  fontScale: number;
  artistMixes: DiscoverMixesSection;
  magicQueue: MagicQueueSection;
  songCardRenders: Map<string, number>;
  scrollHandlers: number;
  scrollViewsMounted: number;
  scrollViewsUnmounted: number;
  homeTilesCalls: number;
  registered: Set<readonly { kind: string; id: number | string }[]>;
  crossfadesMounted: number;
  orbit: readonly MagicQueueSeed<PlayableSongRow>[];
  artistRenders: number;
  mostPlayedRenders: number;
  /** What each row offers Home's pull. */
  offered: Map<string, { run: () => void } | undefined>;
  redrawPlaylists?: () => void;
  redrawOrbit?: () => void;
  lastScrollHandler: ((event: { contentOffset: { x: number } }) => void) | null;
}

const initialPages = [makePage(0), makePage(1), makePage(2)];

const harness: Harness = {
  sections: ["artist-mixes", "made-for-you"],
  playlists: [],
  ytMusic: true,
  width: 392.72727272727275,
  fontScale: 1,
  artistMixes: { kind: "hidden", failed: false },
  magicQueue: {
    shown: { kind: "pages", pages: initialPages },
    refresh: () => {},
  },
  songCardRenders: new Map(),
  scrollHandlers: 0,
  scrollViewsMounted: 0,
  scrollViewsUnmounted: 0,
  homeTilesCalls: 0,
  registered: new Set(),
  crossfadesMounted: 0,
  orbit: [],
  artistRenders: 0,
  mostPlayedRenders: 0,
  offered: new Map(),
  lastScrollHandler: null,
};
Object.assign(globalThis, { [HARNESS]: harness });

const host = (name: string) =>
  stubModule(
    `import { createElement } from ${reactModule}; export const ${name} = (props) => createElement(${JSON.stringify(name)}, props, props.children);`,
  );

const noop = (...names: string[]) =>
  stubModule(names.map((name) => `export const ${name} = () => null;`).join("\n"));

// Load the real menu dispatcher before Home, with only its service boundaries stubbed.
await loadWithStubs(
  [import.meta.resolve("../playback/itemActions.ts")],
  itemActionStubs({
    targetEntries: `async target => ${shared}.community.read(target)`,
    ytMusicEnabled: "() => true",
    queueDiscoverSongs: `(songs, where) => ${shared}.community.queue(songs, where)`,
    openAddToPlaylist: `request => ${shared}.community.picker(request)`,
  }),
);

const homeStubs = {
  ...nativeStubs(),
  "@tabler/icons-react-native/IconDisc": stubModule("export default () => null"),
  "@tabler/icons-react-native/IconMusic": stubModule("export default () => null"),
  "@tabler/icons-react-native/IconStar": stubModule("export default () => null"),
  "@tabler/icons-react-native/IconUser": stubModule("export default () => null"),
  "@tabler/icons-react-native/IconRefresh": stubModule("export default () => null"),
  "react-native": stubModule(`
    export const View = "view";
    export const AccessibilityInfo = { announceForAccessibility: () => {} };
    export const useWindowDimensions = () => ({ width: ${shared}.width, height: 800, fontScale: ${shared}.fontScale });
  `),
  "react-native-reanimated": stubModule(`
    export const useDerivedValue = read => ({ get: read });
    import { useMemo, useRef, useState } from ${reactModule};
    export default { View:"AnimatedView" };
    export const useReducedMotion = () => false;
    export const LayoutAnimationConfig = ({children})=>children;
    export const Easing = { out: value=>value, exp: "exp", cubic: "cubic", quad: "quad" };
    export const interpolateColor = (_value, _input, colors) => colors[0];
    export const ReduceMotion = { Never: "never" };
    export class Keyframe { duration() { return this; } reduceMotion() { return this; } }
    export const withTiming = value=>value;
    export const useAnimatedStyle = (style) => style();
    export const useAnimatedRef = () => useRef({ scrollTo: () => {} });
    export const useSharedValue = (initial) =>
      useState(() => {
        let value = initial;
        return { get: () => value, set: (next) => { value = next; } };
      })[0];
    export const useAnimatedScrollHandler = (handler, deps = []) =>
      useMemo(() => {
        ${shared}.scrollHandlers += 1;
        ${shared}.lastScrollHandler = (event) => {
          handler.onBeginDrag();
          handler.onScroll(event);
        };
        return handler.onScroll;
      }, deps);
  `),
  "react-native-worklets": stubModule(`export const scheduleOnRN = (fn, ...args) => fn(...args);`),
  "@/lib/renderCost": stubModule(`export const RenderCost = ({ children }) => children;`),
  "./useHomeFollow": stubModule(
    `export const HomeFollowProvider = ({ children }) => children; export const useHomeFollowPresence = () => true; export const useHomeFollow = () => ({releaseCards:${shared}.followed ?? []});`,
  ),
  "./NewReleases": noop("NewReleases"),
  "./FollowedMixActions": stubModule(
    `export const openFollowedMixActions = (cards)=>{${shared}.followedMenu=cards};`,
  ),
  "./UpcomingShows": noop("UpcomingShows"),
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
    const localisation = {
      strings: {
        library: { noSongs: "No songs",playlistLabel:(title,detail)=> title + ", " + detail },
        madeForYou:{ names:{justArrived:"Just arrived"} },
        downloads: { downloaded: "Downloaded" },
        playbackText: { communityPlaylists: "Community playlists" },
        newReleases:{playSection:name=>"Play "+name}, home: { followedArtistsMix:"Followed artists mix",newReleasesMix:"New releases mix",yourPlaylists:"Your playlists", playlists:"Playlists", artistMixes:"Made for you",mixesAndPlaylists:"Mixes and playlists", seeAll: "See all", recentlyPlayed:{mixes:{mix:"Mix"}}, sections: { favorites:"Favorites", "most-played":"Most played", "magic-queue": "Magic Queue", "artist-mixes": "Artist mixes" } },
        discover: {
          andOthers: catalogueOf("en").discover.andOthers,
          mixTitle: name => name + " mix", songs: n => String(n), rows: { "magic-queue": "Magic Queue", "artist-mixes": "Artist mixes" },
          saved: name => "Saved " + name,
          refreshPage: "Refresh this page",
          findingSongs: "Finding songs",
          updating: "Updating",
          refresh: { "artist-mixes": "Refresh artist mixes" },
          pageOf: (name, now, count) => name + ", page " + now + " of " + count,
          startMagicQueue: (title) => "Start " + title,
        },
        stats: { plays: (n) => String(n), facts: {songs:'Songs',albums:'Albums',artists:'Artists'} },
        itemActions: { labels: { select: "Select" } },
      },
    };
    export const useLocalisation = () => localisation;
  `),
  "@/lib/timingRouter": stubModule(`export const router = { push: path => ${shared}.route=path };`),
  "@wave/client/artworkUri": stubModule(`export const artworkUri = () => undefined;`),
  "@/catalog/CoverRow": stubModule(
    `export const COVER_ROW_TILE = 120, COMPACT_SHELF = {}; import { createElement } from ${reactModule}; export const CoverRow = (props) => createElement("CoverRow", props);`,
  ),
  "@/catalog/cards/PlaylistCard": host("PlaylistCard"),
  "@/catalog/CrossfadeCoverRow": host("CrossfadeCoverRow"),
  "@/catalog/cards/SongCard": stubModule(`
    import { createElement } from ${reactModule};
    export const SongCard = (props) => {
      const count = ${shared}.songCardRenders.get(props.title) ?? 0;
      ${shared}.songCardRenders.set(props.title, count + 1);
      return createElement("SongCard", props);
    };
  `),
  "@/catalog/grid": stubModule(
    `export {twoLineRowHeight} from ${JSON.stringify(import.meta.resolve("../catalog/grid.ts"))}; export const CELL = 8; export const grid = { margin: 16, gutter: 12, row: 56, rowCover: 48 };`,
  ),
  "@/catalog/Skeletons": stubModule(
    `export const SkeletonGroup = ({ children }) => children; export const SongCardSkeleton = () => null;`,
  ),
  "@/catalog/TitledSection": stubModule(
    `import { createElement } from ${reactModule}; export const TitledSection = props => createElement("TitledSection", props, !props.selecting && props.control, props.children);`,
  ),
  "@/components/Text": host("Text"),
  "@/motion/Press": host("Press"),
  "@/components/TextButton": host("TextButton"),
  "@/components/IconButton": host("IconButton"),
  "@/components/RecommendationsFailed": host("RecommendationsFailed"),
  "@/library/routes": stubModule(
    `export const currentPath = () => null, openStatsSeeAll = (...args) => { ${shared}.stats = args; }, prefetchPlaylist = () => null; export const openPlaylist = id => { ${shared}.openedPlaylist = id; };`,
  ),
  "@/library/TrackList": stubModule(`export const songCount = () => "";`),
  "@/motion/Crossfade": stubModule(`
    import { createElement, useEffect } from ${reactModule};
    export const Crossfade = (props) => {
      useEffect(() => { ${shared}.crossfadesMounted += 1; }, []);
      return createElement("Crossfade", props, props.children);
    };
  `),
  "@/motion/HeldScrollLock": stubModule(`
    import { createElement, useEffect } from ${reactModule};
    export const HeldScrollView = "TabStrip";
    export const HeldAnimatedScrollView = (props) => {
      useEffect(() => {
        ${shared}.scrollViewsMounted += 1;
        return () => { ${shared}.scrollViewsUnmounted += 1; };
      }, []);
      return createElement("ScrollView", props, props.children);
    };
  `),
  "@/motion/Appear": stubModule(`export const Appear = ({ children }) => children;`),
  "@/motion/menuLongPress": stubModule(`export const menuLongPress = (fn) => fn;`),
  "@/playback/ActionsMenu": stubModule(
    `export const openTrackActions = () => null; export const openPlaylistActions = (playlist, actions) => { ${shared}.playlistMenu = { id: playlist.id, onSelect: actions.onSelect }; };`,
  ),
  "@/settings/ytMusic": stubModule(`export const useYtMusicEnabled = () => ${shared}.ytMusic;`),
  "@/ytmusic/routes": stubModule(`export const openDiscoverMix = id=>{ ${shared}.openedMix=id };`),
  "@/ytmusic/YtSongActions": noop("openYtSongActions"),
  "@/playback/mixedItems": stubModule(`
    export const mixedTarget = items => ({ kind: "mixed", items });
    export const discoverMixItem = (m) => ({ kind: "mix", id: m.id });
    export const playlistItem = (p) => ({ kind: "playlist", id: p.id });
    export const trackItem = (s) => ({ kind: "track", id: s.id });
    export const ytTrackItem = (s) => ({ kind: "yt", id: s.videoId });
  `),
  "@/overlay/MenuChoices": host("MenuChoices"),
  "@/overlay/CardHeading": stubModule(`
    import { createElement } from ${reactModule};
    export const CardHeading = ({ children }) => children;
    export const CardHeadingLines = props => createElement("CardHeadingLines", props);
  `),
  "@/catalog/Artwork": host("Artwork"),
  "@/overlay/MenuArtwork": host("MenuArtwork"),
  "@/motion/pressedRect": noop("pressedRect"),
  "@/overlay/alert": noop("showError", "showMessage"),
  "@/overlay/toast": stubModule(
    `export const showToast = text => ${shared}.community.toast(text);`,
  ),
  "@/library/importPlaylists": stubModule(
    `export const saveImportedPlaylist = (...args) => ${shared}.community.save(...args);
     export const offerImportUndo = () => false;`,
  ),
  "@/playback/actionTargets": stubModule(
    `export const targetEntries = async target => ${shared}.community.read(target);`,
  ),
  "@/ytmusic/YtDownloads": stubModule(
    `export const runYtDownloadAction = (...args) => ${shared}.community.download(...args);`,
  ),
  "@/overlay/overlay": stubModule(
    `export const followUp = work => work(); export const openOverlay = request => { ${shared}.sheet = request; };`,
  ),
  "@/selection/useHomeSelection": stubModule(`
    import { useLayoutEffect } from ${reactModule};
    export const useHomeTiles = (selection, items) => {
      useLayoutEffect(() => {
        ${shared}.homeTilesCalls += 1;
        ${shared}.registered.add(items);
        return () => { ${shared}.registered.delete(items); };
      }, [selection, items]);
    };
  `),
  "./discoverMixes": stubModule(
    `export const refreshMixes = () => {}, useDiscoverMixes = () => ${shared}.artistMixes, useDiscoverMixesFocus = () => {};`,
  ),
  "./DiscoverMixActions": stubModule(
    `export const openDiscoverMixActions = (mix,{onSelect}) => { ${shared}.mixMenu={id:mix.id,onSelect}; };`,
  ),
  "./DiscoverMixesSkeleton": stubModule(
    `export const DiscoverMixesSkeleton = () => { ${shared}.artistRenders++; return null; };`,
  ),
  "./DjCard": noop("DjCard"),
  "./HomeRefreshControl": stubModule(
    `import { useLayoutEffect } from ${reactModule};
    export const useHomeRefresh = (id, refresh) => {
      useLayoutEffect(() => {
        if (!refresh) return;
        ${shared}.offered.set(id, refresh);
        return () => { ${shared}.offered.delete(id); };
      }, [id, refresh]);
    };`,
  ),
  "./discoverRefresh": stubModule(`export const discoverRefreshAccessibility = () => ({});`),
  "./magicQueueSection": stubModule(`
    export const startMagicQueueFrom = () => {};
    export const startStreamedMagicQueueFrom = () => {};
    export const useMagicQueueSection = () => ${shared}.magicQueue;
  `),
  "./homeDiscoverRows": stubModule(`
    export const useHomeDiscoverRows = () => ({
      artistMixes: ${shared}.artistMixes,
      magicQueue: ${shared}.magicQueue,
    });
  `),
  "./fromYourLibrary": stubModule(`
    import { useReducer } from ${reactModule};
    export const useFromYourLibrary = () => {
      const [, redraw] = useReducer(x => x + 1, 0);
      ${shared}.redrawPlaylists = redraw;
      return ${shared}.playlists;
    };`),
  "@/madeForYou/madeForYou": stubModule(
    `export const useMadeForYouCards = () => ${shared}.smart; export const useReleasesForYouPlaylist = () => ${shared}.releaseList; export const cardMosaic = list => list.paths;`,
  ),
  "@/madeForYou/smartRules": stubModule('export const useSmartCaption=()=>()=>"Added this week";'),
  "@/madeForYou/releasesForYou": stubModule(`export const useReleasesForYouRefresh = () => {};`),
  "@/madeForYou/routes": stubModule(
    `export const openSmartPlaylist = id=>{ ${shared}.openedSmart=id };`,
  ),
  "@/madeForYou/SmartPlaylistCards": noop("openSmartPlaylistActions"),
  "./homeArrangement": stubModule(
    `export const useHomeArrangement = () => ({ sections: ${shared}.sections, firstSources: ${shared}.firstSources, discoverRows: ["magic-queue"] });`,
  ),
  "./inYourOrbit": stubModule(`
    import { useReducer } from ${reactModule};
    export const tapInYourOrbit = () => {};
    export const useInYourOrbit = () => {
      const [, redraw] = useReducer(x => x + 1, 0);
      ${shared}.redrawOrbit = redraw;
      return ${shared}.orbit;
    };
  `),
  "./OtherOrbits": stubModule("export const OtherOrbitsSection = ({ownGrid}) => ownGrid ?? null;"),
  "./mostPlayedOfAllTime": stubModule(
    `export const useMostPlayedOfAllTime = () => { ${shared}.mostPlayedRenders++; return ${shared}.ranking; };`,
  ),
  "./HomeSections": stubModule(
    `import { createElement } from ${reactModule}; export const AlbumShelf = "album-shelf", ArtistShelf = "artist-shelf", MixedSongRows="mixed-songs",MostPlayedRows="ranked-songs";
      export const countedPlays = row => row.playCount, MostPlayedAlbumRows = "album-rows";
      export const MostPlayedArtistRows = props => createElement("artist-rows",props, ...props.artists.map(props.below));`,
  ),
  "./HomeStats": noop("HomeStats"),
  "./RecentlyPlayedShelf": noop("RecentlyPlayedShelf"),
  "./HomeSectionSpace": noop("HomeSectionSpace"),
  "./homeSnapshot": stubModule(
    `export const noteCarouselPage = () => {}; export const snapshotCarouselPage = () => 0;`,
  ),
};
const [
  { HomeDiscoverRowsProvider, HomeSection },
  { openCommunityPlaylistActions },
  { UnderlinedTabs },
] = await loadWithStubs<
  [
    typeof import("./HomeSection.tsx"),
    typeof import("./CommunityPlaylistActions.tsx"),
    typeof import("../components/UnderlinedTabs.tsx"),
  ]
>(
  [
    import.meta.resolve("./HomeSection.tsx"),
    import.meta.resolve("./CommunityPlaylistActions.tsx"),
    import.meta.resolve("../components/UnderlinedTabs.tsx"),
  ],
  homeStubs,
);

const frameClock = () => {
  let waiting: FrameRequestCallback[] = [];
  const original = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (callback) => waiting.push(callback);
  globalThis.cancelAnimationFrame = (id: number | null | undefined) => {
    if (id == null) return;
    waiting[id - 1] = () => {};
  };
  return {
    step: () => {
      const due = waiting;
      waiting = [];
      act(() => due.forEach((callback) => callback(0)));
    },
    drain: () => {
      for (let i = 0; i < 20 && waiting.length > 0; i++) {
        const due = waiting;
        waiting = [];
        act(() => due.forEach((callback) => callback(0)));
      }
    },
    restore: () => {
      globalThis.requestAnimationFrame = original;
      globalThis.cancelAnimationFrame = originalCancel;
    },
  };
};

const totalRenders = (prefix?: string): number => {
  let sum = 0;
  for (const [title, count] of harness.songCardRenders) {
    if (prefix === undefined || title.startsWith(prefix)) sum += count;
  }
  return sum;
};

const home = {};

const renderDiscoverRow = (id: "magic-queue" | "artist-mixes") => {
  const props = { home, children: createElement(HomeSection, { id, home }) };
  return createElement(HomeDiscoverRowsProvider, props);
};

test("fractional Android widths keep three songs per row, including a short final row", () => {
  const clock = frameClock();
  const original = harness.magicQueue;
  const beforeWidth = harness.width;
  const beforeScale = harness.fontScale;
  let renderer: ReactTestRenderer | undefined;
  try {
    harness.width = 392.72727272727275;
    harness.fontScale = 1;
    harness.magicQueue = {
      shown: { kind: "pages", pages: [makePage(0), makePage(1).slice(0, 7)] },
      refresh: () => {},
    };
    act(() => {
      renderer = create(renderDiscoverRow("magic-queue"));
    });
    clock.drain();
    const rows = renderer!.root.findAll(
      (node) =>
        node.type === "view" &&
        node.props.style?.flexDirection === "row" &&
        node.findAllByType("SongCard" as never).length > 0,
    );
    assert.deepEqual(
      rows.map((row) => row.findAllByType("SongCard" as never).length),
      [3, 3, 3, 3, 3, 1],
    );
    assert.ok(rows.every((row) => row.props.style.flexWrap !== "wrap"));
  } finally {
    act(() => renderer?.unmount());
    harness.magicQueue = original;
    harness.width = beforeWidth;
    harness.fontScale = beforeScale;
    clock.restore();
  }
});

test("MagicQueueRow stages first-frame tiles, ignores subpixel onLayout rounding, and keeps pages memoized across swipes, page refresh, and Artist mixes updates", () => {
  const clock = frameClock();
  const pages = [makePage(0), makePage(1), makePage(2)];
  Object.assign(harness, {
    width: 392.72727272727275,
    fontScale: 1,
    artistMixes: { kind: "hidden", failed: false },
    magicQueue: { shown: { kind: "pages", pages }, refresh: () => {} },
    songCardRenders: new Map(),
    scrollHandlers: 0,
    scrollViewsMounted: 0,
    scrollViewsUnmounted: 0,
    homeTilesCalls: 0,
    lastScrollHandler: null,
  });

  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(renderDiscoverRow("magic-queue"));
    });

    // 1. First-frame mount is staged: only row 1 (3 tiles) of page 0 mounts immediately.
    assert.equal(
      renderer!.root.findAllByType("SongCard" as never).length,
      3,
      "first frame mounts only the first row (3 tiles) of the visible page",
    );

    assert.equal(renderer!.root.findAllByType("SongCard" as never)[0]!.props.overlay, "compact");
    const refreshButton = renderer!.root.findByType("IconButton" as never);
    assert.equal(refreshButton.props.label, "Refresh this page");
    assert.equal(refreshButton.props.caption, undefined);
    // The dots and Refresh share the heading's row, Refresh last, in the corner.
    const head = renderer!.root.find(
      (node) =>
        node.type === "view" &&
        /justify-between/.test(node.props.className ?? "") &&
        node.findAllByProps({ accessibilityRole: "header" }).length > 0,
    );
    const roles = head
      .findAll((node) => node.props.accessibilityRole === "adjustable" || node === refreshButton)
      .map((node) => (node === refreshButton ? "refresh" : "dots"));
    assert.equal(roles.at(-1), "refresh");
    assert.ok(roles.includes("dots"));
    // 2. Subpixel onLayout rounding (and 0-width collapse) must not remount the carousel or re-render tiles.
    const layoutView = renderer!.root.find(
      (node) =>
        node.type === "view" &&
        typeof node.props.onLayout === "function" &&
        node.props.collapsable !== false,
    );
    const rendersBeforeLayout = totalRenders();
    act(() => {
      layoutView.props.onLayout({ nativeEvent: { layout: { width: 360.7272644042969 } } });
      layoutView.props.onLayout({ nativeEvent: { layout: { width: 0 } } });
    });
    assert.equal(harness.scrollViewsMounted, 1, "carousel does not remount on subpixel layout");
    assert.equal(harness.scrollViewsUnmounted, 0);
    assert.equal(totalRenders(), rendersBeforeLayout, "no extra tile renders on subpixel layout");

    // Drain staged frames so all 3 pages (27 tiles) finish mounting.
    clock.drain();
    assert.equal(renderer!.root.findAllByType("SongCard" as never).length, 27);
    assert.equal(totalRenders(), 27, "staging does not redraw earlier rows");
    assert.equal(
      harness.homeTilesCalls,
      3,
      "each page registers its tiles once (3 total, not 27 per-tile layout effects)",
    );

    // 3. Swiping to page 1 must not re-render any MagicQueuePage/tile or re-register scroll worklet.
    const rendersBeforeSwipe = totalRenders();
    const handlersBeforeSwipe = harness.scrollHandlers;
    const tileCallsBeforeSwipe = harness.homeTilesCalls;
    act(() => {
      harness.lastScrollHandler!({ contentOffset: { x: 392.72727272727275 } });
    });
    assert.equal(totalRenders(), rendersBeforeSwipe, "swiping pages re-renders zero tiles");
    assert.equal(
      harness.scrollHandlers,
      handlersBeforeSwipe,
      "swiping keeps the scroll handler stable",
    );
    assert.equal(harness.homeTilesCalls, tileCallsBeforeSwipe, "swiping skips useHomeTiles churn");

    // 4. Updating Artist mixes in HomeDiscoverRowsProvider must not re-render Magic Queue.
    harness.artistMixes = { kind: "skeleton", failed: false };
    act(() => {
      renderer!.update(renderDiscoverRow("magic-queue"));
    });
    assert.equal(
      totalRenders(),
      rendersBeforeSwipe,
      "artistMixes updates never re-render Magic Queue",
    );
    assert.equal(harness.scrollHandlers, handlersBeforeSwipe);

    // 5. Refreshing page 0 alone re-renders only page 0, leaving pages 1 and 2 untouched.
    const p1Before = totalRenders("p1-");
    const p2Before = totalRenders("p2-");
    const nextPages = [makePage(0, "refreshed-"), pages[1]!, pages[2]!];
    harness.magicQueue = {
      shown: { kind: "pages", pages: nextPages },
      refresh: harness.magicQueue.refresh,
    };
    act(() => {
      renderer!.update(renderDiscoverRow("magic-queue"));
    });
    assert.equal(totalRenders("p1-"), p1Before, "refreshing page 0 does not re-render page 1");
    assert.equal(totalRenders("p2-"), p2Before, "refreshing page 0 does not re-render page 2");
    assert.equal(
      totalRenders("refreshed-0-"),
      9,
      "only the refreshed page renders its 9 new tiles",
    );
  } finally {
    act(() => renderer?.unmount());
    clock.restore();
  }
});

test("pulling Home down draws every Magic Queue page again, whichever is in sight, with no toast", () => {
  const clock = frameClock();
  const asked: unknown[][] = [];
  harness.magicQueue = {
    shown: { kind: "pages", pages: initialPages },
    refresh: (...asks) => void asked.push(asks),
  };
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(renderDiscoverRow("magic-queue"));
    });
    clock.drain();
    act(() => harness.lastScrollHandler!({ contentOffset: { x: harness.width } }));
    act(() => renderer!.root.findByType("IconButton" as never).props.onPress());
    assert.deepEqual(asked.splice(0), [[1]], "the footer refreshes only the page in sight");
    act(() => harness.offered.get("magic-queue")!.run());
    assert.deepEqual(asked, [["all", false]]);
  } finally {
    act(() => renderer?.unmount());
    clock.restore();
    harness.magicQueue = { shown: { kind: "pages", pages: initialPages }, refresh: () => {} };
  }
});

test("mounting the Library shelf after Home leaves Home's Magic Queue in charge of the pull", () => {
  const clock = frameClock();
  let screen: ReactTestRenderer | undefined;
  let shelf: ReactTestRenderer | undefined;
  const original = harness.magicQueue;
  const asked: unknown[][] = [];
  try {
    harness.magicQueue = { ...original, refresh: (...args) => void asked.push(args) };
    harness.offered.clear();
    act(() => {
      screen = create(renderDiscoverRow("magic-queue"));
    });
    harness.magicQueue = original;
    act(() => {
      shelf = create(createElement(HomeSection, { id: "magic-queue", home, compact: true }));
    });
    act(() => harness.offered.get("magic-queue")!.run());
    assert.deepEqual(asked, [["all", false]]);
  } finally {
    harness.magicQueue = original;
    act(() => {
      shelf?.unmount();
      screen?.unmount();
    });
    clock.restore();
  }
});

test("a new In your orbit list crossfades each place, mounting no new Crossfade over the old song", () => {
  const clock = frameClock();
  const before = makePage(0);
  // The same songs a place later, and a new one first: most only move.
  const after = [makePage(1)[0]!, ...before.slice(0, 8)];
  Object.assign(harness, { orbit: before, crossfadesMounted: 0 });
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(HomeSection, { id: "in-your-orbit", home }));
    });
    clock.drain();
    const swapKeys = () =>
      renderer!.root
        .findAllByType("Crossfade" as never)
        .map((place) => place.props.swapKey as string);
    const first = swapKeys();
    assert.equal(first.length, 9);
    assert.equal(harness.crossfadesMounted, 9);

    harness.orbit = after;
    act(() => harness.redrawOrbit!());
    assert.deepEqual(swapKeys().slice(1), first.slice(0, 8), "each place shows its new song");
    assert.equal(harness.crossfadesMounted, 9, "every place keeps its Crossfade");
  } finally {
    act(() => renderer?.unmount());
    clock.restore();
    harness.orbit = [];
  }
});

const artistMixes = (length: number) =>
  Array.from({ length }, (_, i) => ({
    id: String(i),
    seed: { id: String(i), kind: "artist" as const, from: "plays" as const, name: "Artist " + i },
    songs: [
      {
        source: "stream" as const,
        song: { ...streamSong(String(i), "Song"), artworkUrl: "https://example.org/" + i },
      },
    ],
  }));

test("Artist mixes keep two columns at fractional widths, open the mix page, and clamp the page after refresh", () => {
  const clock = frameClock();
  const previous = harness.artistMixes;
  const mixes = artistMixes(7);
  let renderer!: ReactTestRenderer;
  try {
    harness.artistMixes = { kind: "mixes", failed: false, updating: false, mixes };
    act(() => {
      renderer = create(renderDiscoverRow("artist-mixes"));
    });
    clock.drain();
    const rows = renderer.root.findAll(
      (node) =>
        node.type === "view" &&
        node.props.style?.flexDirection === "row" &&
        node.findAllByType("PlaylistCard" as never).length > 0,
    );
    assert.deepEqual(
      rows.map((row) => row.findAllByType("PlaylistCard" as never).length),
      [2, 2, 2, 1],
    );
    const cards = () => renderer.root.findAllByType("PlaylistCard" as never);
    assert.equal(renderer.root.findAllByType(UnderlinedTabs).length, 0);
    assert.ok(cards().every((card) => card.props.shortcut && card.props.size === 48));
    assert.equal(cards()[6]!.props.name, "Artist 6 mix");
    assert.match(cards()[6]!.props.label, /^Artist 6 mix,/);
    assert.deepEqual(cards()[6]!.props.paths, ["https://example.org/6"]);
    act(() => cards()[6]!.props.onPress());
    assert.equal(harness.openedMix, mixes[6]!.id);
    const dots = () =>
      renderer.root.findByProps({
        accessibilityRole: "adjustable",
        accessibilityLabel: "Made for you",
      }).props;
    assert.equal(dots().accessibilityValue.max, 2);
    act(() => dots().onAccessibilityAction({ nativeEvent: { actionName: "increment" } }));
    assert.equal(dots().accessibilityValue.now, 2);
    harness.artistMixes = {
      kind: "mixes",
      failed: false,
      updating: false,
      mixes: mixes.slice(0, 3),
    };
    act(() => renderer.update(renderDiscoverRow("artist-mixes")));
    assert.equal(cards().length, 3);
    assert.equal(renderer.root.findAllByProps({ accessibilityRole: "adjustable" }).length, 0);
    assert.ok(harness.offered.has("artist-mixes"));
  } finally {
    act(() => renderer?.unmount());
    harness.artistMixes = previous;
    delete harness.openedMix;
    clock.restore();
  }
});

test("a new Magic Queue page does not redraw the Artist mixes row", () => {
  harness.artistMixes = { kind: "skeleton", failed: false };
  harness.artistRenders = 0;
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(renderDiscoverRow("artist-mixes"));
    });
    assert.equal(harness.artistRenders, 1);
    harness.magicQueue = { ...harness.magicQueue, shown: { kind: "pages", pages: [makePage(0)] } };
    act(() => renderer!.update(renderDiscoverRow("artist-mixes")));
    assert.equal(harness.artistRenders, 1);
  } finally {
    act(() => renderer?.unmount());
  }
});

test("a playlist shelf with the same songs does not register its selection tiles again", () => {
  harness.playlists = personalPlaylists(1);
  harness.sections = ["made-for-you"];
  harness.homeTilesCalls = 0;
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(
        createElement(HomeSection, { id: "from-your-library", home, compact: true }),
      );
    });
    assert.equal(harness.homeTilesCalls, 1);
    act(() => harness.redrawPlaylists!());
    assert.equal(harness.homeTilesCalls, 1);
  } finally {
    act(() => renderer?.unmount());
    harness.playlists = [];
    harness.sections = ["artist-mixes", "made-for-you"];
  }
});

const actionOf = (entry: { action: string }) => entry.action;

test("a community playlist in search still opens its own sheet with three immediate and three extra actions", async () => {
  const calls: unknown[] = [];
  const song = streamSong("online", "Streamed song");
  let tracks: unknown[] = [
    { source: "library", track: librarySong(3, "Here") },
    { source: "stream", song },
  ];
  let picker: { songs: () => Promise<unknown[]> } | undefined;
  harness.community = {
    queue: (songs, where) => calls.push([where, songs]),
    picker: (request) => {
      picker = request;
    },
    read: (target) => {
      calls.push(target);
      return tracks;
    },
    save: (name, songs) => {
      calls.push([name, songs]);
      return { name };
    },
    download: (action, songs, _, origin) => calls.push([action, songs, origin]),
    toast: (message) => calls.push(message),
  };
  let menu!: ReactTestRenderer;
  const item = {
    kind: "ytPlaylist" as const,
    item: { playlistId: "VL1", title: "Hits", author: "Owner", artworkUrl: null },
  };
  try {
    openCommunityPlaylistActions(item, () => calls.push(["select", item]));
    assert.equal(harness.sheet?.sheet, true);
    act(() => {
      menu = create(harness.sheet!.render(() => {}));
    });
    const head = menu.root.findByType("CardHeadingLines" as never).props;
    assert.equal(head.title, "Hits");
    assert.equal(head.subtitle, "Owner");
    const { entries, more } = menu.root.findByType("MenuChoices" as never).props;
    assert.deepEqual(entries.map(actionOf), ["playNext", "addToQueue", "addToPlaylist"]);
    assert.deepEqual(more.map(actionOf), ["saveAsPlaylist", "download", "select"]);
    assert.deepEqual(calls, [], "opening the menu does not fetch tracks");
    const target = {
      kind: "mixed",
      items: [
        {
          kind: "ytPlaylist",
          item: { playlistId: "VL1", title: "Hits", author: "Owner", artworkUrl: null },
        },
      ],
    };
    for (const [index, where] of ["playNext", "addToQueue"].entries()) {
      await act(async () => {
        entries[index].onPress();
      });
      assert.deepEqual(calls.splice(0), [target, [where, tracks]]);
    }
    entries[2].onPress();
    assert.ok(picker);
    assert.deepEqual(await picker.songs(), [
      { source: "library", trackId: 3 },
      { source: "stream", song },
    ]);
    assert.deepEqual(calls.splice(0), [target]);
    more[2].onPress();
    assert.deepEqual(calls.splice(0), [["select", target.items[0]]]);
    await act(async () => {
      more[0].onPress();
    });
    assert.deepEqual(calls.splice(0), [
      target,
      [
        "Hits",
        [
          { source: "library", trackId: 3 },
          { source: "stream", song },
        ],
      ],
      "Saved Hits",
    ]);
    await act(async () => {
      more[1].onPress();
    });
    assert.deepEqual(calls.splice(0), [
      target,
      ["downloadPlaylist", [song], { kind: "playlist", id: "VL1", name: "Hits" }],
    ]);
    tracks = [];
    await act(async () => {
      more[0].onPress();
    });
    assert.deepEqual(
      calls,
      [target, "No songs"],
      "an empty read cannot replace an existing playlist",
    );
  } finally {
    act(() => {
      menu?.unmount();
    });
  }
});

test("Home omits the retired community shelf and empty smart playlists", () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(HomeSection, { id: "community-playlists", home }));
  });
  assert.equal(tree.root.findAllByType("PlaylistCard" as never).length, 0);
  act(() => tree.update(createElement(HomeSection, { id: "made-for-you", home })));
  assert.equal(tree.root.findAllByType("PlaylistCard" as never).length, 0);
  assert.equal(tree.root.findAllByType(UnderlinedTabs).length, 0);
  act(() => tree.unmount());
});

test("Most played shows Favorites before history arrives and retains the migrated choice", () => {
  const width = harness.width;
  harness.width = 320;
  harness.firstSources = ["favorites"];
  const favorites = [{ source: "stream" as const, song: streamSong("x", "Favorite") }];
  let tree!: ReactTestRenderer;
  try {
    act(() => {
      tree = create(createElement(HomeSection, { id: "most-played", home: { favorites } }));
    });
    const rows = () => tree.root.findByType("mixed-songs" as never).props;
    assert.equal(rows().rows, favorites);
    assert.deepEqual(rows().context, { kind: "home", id: "favorites" });
    assert.equal(tree.root.findByType("TitledSection" as never).props.title, "Favorites");
    const selection = rows().selection;
    harness.ranking = {
      albums: [{ item: { name: "Album" } }],
      artists: [{ item: { name: "Artist" } }],
    };
    const home = { favorites, mostPlayed: [{} as never] };
    act(() => tree.update(createElement(HomeSection, { id: "most-played", home })));
    const control = () => tree.root.findByType(UnderlinedTabs).props;
    const before = tree.root.findByType("mixed-songs" as never);
    const switchFrame = tree.root.find(
      (node) => node.type === ("AnimatedView" as never) && typeof node.props.exiting === "function",
    );
    assert.equal(switchFrame.props.exiting().animations.opacity, 0);
    assert.equal(control().selected, "favorites");
    assert.equal(tree.root.findByProps({ accessibilityRole: "tablist" }).props.horizontal, true);
    assert.deepEqual(
      control().segments.map((s: { label: string }) => s.label),
      ["Songs", "Albums", "Artists", "Favorites"],
    );
    act(() => control().onSelect("songs"));
    assert.equal(tree.root.findByType("mixed-songs" as never).props.context.id, "most-played");
    act(() => control().onSelect("favorites"));
    assert.equal(rows().selection, selection);
    act(() => tree.root.findByType("TitledSection" as never).props.action.onPress());
    assert.equal(harness.route, "/library/favorites");
    act(() =>
      tree.update(
        createElement(HomeSection, {
          id: "most-played",
          home,
          selection: { ...selection, selecting: true },
        }),
      ),
    );
    assert.equal(rows().selection.selecting, true);
    assert.equal(tree.root.findByType("mixed-songs" as never), before);
    assert.equal(tree.root.findAllByType(UnderlinedTabs).length, 0);
  } finally {
    act(() => tree?.unmount());
    harness.width = width;
    delete harness.firstSources;
    delete harness.ranking;
    delete harness.route;
  }
});

test("a mix update renders only Most played's mix links, and none of it under another tab", () => {
  const previous = harness.artistMixes;
  const rows = { mostPlayed: [], favorites: [] };
  let tree!: ReactTestRenderer;
  const draw = () => {
    const props = {
      home: rows,
      children: createElement(HomeSection, { id: "most-played", home: rows }),
    };
    return createElement(HomeDiscoverRowsProvider, props);
  };
  /** The mixes refresh three times, each answer a new one. */
  const refresh = () => {
    for (let count = 1; count <= 3; count++) {
      harness.artistMixes = {
        kind: "mixes",
        failed: false,
        updating: false,
        mixes: artistMixes(count),
      };
      act(() => tree.update(draw()));
    }
  };
  const name = artistMixes(1)[0]!.seed.name;
  const played = (title: string) => ({ item: { id: 1, name: title, title }, countedPlays: 9 });
  try {
    for (const tab of ["albums", "artists"] as const) {
      harness.artistMixes = { kind: "hidden", failed: false };
      harness.ranking = { songs: [], albums: [], artists: [], [tab]: [played(name)] };
      act(() => {
        tree = create(draw());
      });
      harness.mostPlayedRenders = 0;
      refresh();
      assert.equal(harness.mostPlayedRenders, 0, tab);
      assert.equal(
        tree.root.findAllByType("TextButton" as never).length,
        tab === "artists" ? 1 : 0,
        "the artist's link still follows the mixes",
      );
      act(() => tree.unmount());
    }
  } finally {
    harness.artistMixes = previous;
    delete harness.ranking;
  }
});

test("the Artists ranking links only to mixes built for its artists", () => {
  const mixed = {
    id: "alice",
    seed: { id: "alice", kind: "artist" as const, name: "Alice", from: "plays" as const },
    songs: [],
  };
  const previous = harness.artistMixes;
  harness.artistMixes = { kind: "mixes", failed: false, updating: false, mixes: [mixed] };
  harness.ranking = {
    artists: [{ item: { name: "ALICE" } }, { item: { name: "Bob" } }],
    albums: [{ item: { name: "Album" } }],
  };
  let renderer!: ReactTestRenderer;
  try {
    const rows = { mostPlayed: [] };
    act(() => {
      const props = {
        home: rows,
        children: createElement(HomeSection, { id: "most-played", home: rows }),
      };
      renderer = create(createElement(HomeDiscoverRowsProvider, props));
    });
    const control = renderer.root.findByType(UnderlinedTabs);
    assert.deepEqual(
      control.props.segments.map((s: { id: string }) => s.id),
      ["albums", "artists"],
    );
    act(() => control.props.onSelect("artists"));
    const link = renderer.root.findByProps({ label: "Mix" });
    assert.equal(link.props.accessibilityLabel, "Alice mix");
    act(() => link.props.onPress());
    assert.equal(harness.openedMix, "alice");
  } finally {
    delete harness.openedMix;
    act(() => renderer?.unmount());
    harness.artistMixes = previous;
    delete harness.ranking;
  }
});

test("Home swipes across the two shortcut lists and restores each page on a tab press", (t) => {
  const clock = frameClock();
  const previous = harness.artistMixes;
  let tree!: ReactTestRenderer;
  t.after(() => {
    act(() => tree?.unmount());
    clock.restore();
    harness.artistMixes = previous;
    harness.playlists = [];
    delete harness.smart;
    delete harness.openedPlaylist;
    delete harness.playlistMenu;
  });
  harness.playlists = personalPlaylists(8);
  harness.smart = [{ id: "just-arrived", paths: [], count: 4 }];
  harness.artistMixes = { kind: "mixes", failed: false, updating: false, mixes: artistMixes(7) };
  const selected: unknown[] = [];
  const render = (selecting: boolean) => {
    const selection = {
      enabled: true,
      selecting,
      selection: null,
      isChecked: () => true,
      start: (item: unknown) => {
        selected.push(item);
      },
      toggle: (item: unknown) => {
        selected.push(item);
      },
      end: () => {},
      set: () => {},
      show: () => {},
      hide: () => {},
    };
    const props = {
      home,
      children: [
        createElement(HomeSection, { id: "artist-mixes", key: "shared", home, selection }),
        createElement(HomeSection, { id: "made-for-you", key: "smart", home, selection }),
      ],
    };
    return createElement(HomeDiscoverRowsProvider, props);
  };
  act(() => {
    tree = create(render(false));
  });
  clock.drain();
  const tabs = () =>
    tree.root
      .findAllByType("Press" as never)
      .filter((tab) => tab.props.accessibilityRole === "tab");
  const swipe = (index: number) =>
    act(() => harness.lastScrollHandler!({ contentOffset: { x: index * harness.width } }));
  const pager = () => tree.root.findByProps({ accessibilityRole: "adjustable" }).props;
  const shortcuts = () =>
    tree.root.findAllByType("PlaylistCard" as never).filter((card) => card.props.shortcut);
  const playlists = () => shortcuts().filter((card) => card.props.name.startsWith("Playlist "));
  const artists = () => shortcuts().filter((card) => card.props.name.startsWith("Artist "));
  const registered = () => Array.from(harness.registered).flat();
  const nextPage = () =>
    act(() => pager().onAccessibilityAction({ nativeEvent: { actionName: "increment" } }));
  const heading = () => tree.root.findByProps({ accessibilityRole: "header" });
  assert.equal(heading().props.children, "Mixes and playlists");
  assert.equal(heading().props.variant, "title3");
  assert.equal(tree.root.findByType("IconButton" as never).props.label, "Refresh artist mixes");
  assert.equal(tabs()[0]?.props.accessibilityState.selected, true);
  assert.ok(tabs().every((tab) => tab.props.haptic === "selection"));
  assert.deepEqual(
    tabs().map((tab) => tab.props.accessibilityLabel),
    ["Made for you", "Your playlists"],
  );
  assert.deepEqual(
    artists().map((card) => card.props.name),
    Array.from({ length: 7 }, (_, i) => "Artist " + i + " mix"),
  );
  act(() => artists()[0]!.props.onLongPress());
  assert.equal(harness.mixMenu?.id, "0");
  act(() => harness.mixMenu!.onSelect());
  act(() => tree.update(render(true)));
  assert.equal(shortcuts()[1]!.props.checked, true);
  assert.equal(shortcuts()[1]!.props.onLongPress, undefined);
  act(() => shortcuts()[1]!.props.onPress());
  assert.equal(harness.openedMix, undefined);
  assert.deepEqual(selected.splice(0), [
    { kind: "mix", id: "0" },
    { kind: "mix", id: "1" },
  ]);
  delete harness.mixMenu;
  act(() => tree.update(render(false)));
  clock.drain();
  assert.deepEqual(
    registered(),
    Array.from({ length: 7 }, (_, i) => ({ kind: "mix", id: String(i) })),
  );
  assert.ok(harness.offered.has("artist-mixes"));
  assert.equal(pager().accessibilityLabel, "Made for you");
  assert.equal(pager().accessibilityValue.max, 2);
  nextPage();
  assert.equal(pager().accessibilityValue.now, 2);
  act(() => {
    tabs()[0]!.props.onLayout({ nativeEvent: { layout: { x: 0, width: 112 } } });
    tabs()[1]!.props.onLayout({ nativeEvent: { layout: { x: 112, width: 132 } } });
    tabs()[0]!
      .findByType("view" as never)
      .props.onLayout({
        nativeEvent: { layout: { x: 0, width: 100 } },
      });
    tabs()[1]!
      .findByType("view" as never)
      .props.onLayout({
        nativeEvent: { layout: { x: 12, width: 120 } },
      });
  });
  swipe(1.5);
  // The frame ends where the line does, and cuts the fill that starts where the line does.
  const [frame, fill] = tree.root
    .findByType("TabStrip" as never)
    .findAllByType("AnimatedView" as never)
    .map((view) => Object.assign({}, ...view.props.style));
  assert.equal(frame.height, 3);
  assert.equal(frame.borderRadius, 1.5);
  const [ends, starts] = [frame.transform[0].translateX, fill.transform[0].translateX];
  assert.equal(Math.round(ends + starts), 62);
  assert.equal(Math.round(frame.width - starts), 110);
  swipe(2);
  clock.drain();
  assert.equal(heading().props.children, "Mixes and playlists");
  assert.equal(tree.root.findAllByType("IconButton" as never).length, 0);
  assert.equal(tabs()[1]?.props.accessibilityState.selected, true);
  assert.deepEqual(
    playlists().map((card) => card.props.name),
    harness.playlists.map((p) => p.name),
  );
  assert.deepEqual(
    registered(),
    harness.playlists.map(({ id }) => ({ kind: "playlist", id })),
  );
  assert.equal(harness.offered.has("artist-mixes"), false);
  assert.equal(pager().accessibilityLabel, "Your playlists");
  assert.equal(pager().accessibilityValue.max, 2);
  assert.equal(pager().accessibilityValue.now, 1);
  nextPage();
  assert.equal(pager().accessibilityValue.now, 2);
  act(() => tabs()[0]!.props.onPress());
  assert.equal(pager().accessibilityValue.now, 2);
  assert.ok(harness.offered.has("artist-mixes"));
  act(() => tabs()[1]!.props.onPress());
  assert.equal(pager().accessibilityValue.now, 2);
  // Swiping through the boundary always visits the adjacent page. A later tap
  // remembers that new page, even after a previous visit ended on page two.
  swipe(2);
  swipe(1);
  assert.equal(tabs()[0]!.props.accessibilityState.selected, true);
  assert.equal(pager().accessibilityValue.now, 2);
  act(() => tabs()[1]!.props.onPress());
  assert.equal(pager().accessibilityValue.now, 1);
  clock.drain();
  assert.equal(tree.root.findAllByType("CoverRow" as never).length, 0);
  act(() => playlists()[1]!.props.onPress());
  assert.equal(harness.openedPlaylist, 1);
  act(() => playlists()[1]!.props.onLongPress());
  assert.equal(harness.playlistMenu?.id, 1);
  act(() => harness.playlistMenu!.onSelect());
  act(() => tree.update(render(true)));
  assert.equal(tabs().length, 0);
  assert.equal(playlists()[1]!.props.checked, true);
  assert.equal(playlists()[1]!.props.onLongPress, undefined);
  act(() => playlists()[2]!.props.onPress());
  assert.deepEqual(selected, [
    { kind: "playlist", id: 1 },
    { kind: "playlist", id: 2 },
  ]);
  assert.equal(harness.openedPlaylist, 1);
});

test("switching to playlists keeps room for mix messages without announcing them", (t) => {
  const clock = frameClock();
  const previous = harness.artistMixes;
  let tree!: ReactTestRenderer;
  t.after(() => {
    act(() => tree?.unmount());
    clock.restore();
    harness.artistMixes = previous;
    harness.playlists = [];
  });
  harness.playlists = personalPlaylists(1);
  const mixes = artistMixes(7);
  harness.artistMixes = { kind: "mixes", failed: false, updating: true, mixes };
  act(() => {
    tree = create(renderDiscoverRow("artist-mixes"));
  });
  const message = () =>
    tree.root.findAllByType("Text" as never).findLast((node) => node.props.children === "Updating");
  assert.equal(message()?.props.accessibilityLiveRegion, "polite");
  const select = (name: string) =>
    act(() =>
      tree.root
        .findAllByType("Press" as never)
        .find((node) => node.props.accessibilityLabel === name)!
        .props.onPress(),
    );
  select("Your playlists");
  assert.equal(message()?.props.accessibilityLiveRegion, "none");
  assert.equal(message()?.props.importantForAccessibility, "no-hide-descendants");
  harness.artistMixes = { kind: "mixes", failed: true, updating: false, mixes };
  act(() => tree.update(renderDiscoverRow("artist-mixes")));
  const failure = () => tree.root.findByType("RecommendationsFailed" as never).props;
  assert.equal(failure().reserveOnly, true);
  select("Made for you");
  assert.equal(failure().reserveOnly, false);
});

test("personal shortcuts stay visible with YouTube Music disabled or artist mixes loading", (t) => {
  const previous = harness.artistMixes;
  let tree!: ReactTestRenderer;
  t.after(() => {
    act(() => tree?.unmount());
    harness.artistMixes = previous;
    harness.playlists = [];
    harness.ytMusic = true;
  });
  harness.playlists = personalPlaylists(1);
  harness.ytMusic = false;
  harness.artistMixes = { kind: "hidden", failed: false };
  act(() => {
    tree = create(renderDiscoverRow("artist-mixes"));
  });
  const card = () => tree.root.findByType("PlaylistCard" as never).props;
  assert.equal(card().name, "Playlist 0");
  assert.equal(
    tree.root.findByProps({ accessibilityRole: "header" }).props.children,
    "Your playlists",
  );
  assert.equal(card().shortcut, true);
  assert.equal(tree.root.findAllByType(UnderlinedTabs).length, 0);
  assert.equal(harness.offered.has("artist-mixes"), false);
  harness.ytMusic = true;
  harness.artistMixes = { kind: "skeleton", failed: false };
  act(() => tree.update(renderDiscoverRow("artist-mixes")));
  assert.equal(card().name, "Playlist 0");
});

test("release mixes lead the existing grid, open their pages and disappear independently", async (t) => {
  const previous = harness.artistMixes;
  let tree!: ReactTestRenderer;
  const clock = frameClock();
  t.after(() => {
    act(() => tree?.unmount());
    clock.restore();
    harness.artistMixes = previous;
    delete harness.followed;
    delete harness.openedMix;
    delete harness.openedSmart;
    delete harness.followedMenu;
    delete harness.releaseList;
  });
  harness.followed = Array.from({ length: 4 }, (_, i) => ({ artworkUrl: "art" + i }));
  const songs = [
    { source: "library", track: { id: 1 } },
    { source: "stream", song: streamSong("video", "New") },
  ];
  harness.releaseList = { id: "releases-for-you", songs, paths: ["top"] };
  harness.artistMixes = {
    kind: "mixes",
    mixes: [{ id: "mix", seed: { name: "Alice", kind: "artist" }, songs: [] }],
    updating: false,
    failed: false,
  };
  const redraw = () => act(() => tree.update(renderDiscoverRow("artist-mixes")));
  act(() => {
    tree = create(renderDiscoverRow("artist-mixes"));
  });
  clock.drain();
  const cards = () => tree.root.findAllByType("PlaylistCard" as never).map((card) => card.props);
  assert.deepEqual(
    cards().map((c) => c.name),
    ["Followed artists mix", "New releases mix", "Alice mix"],
  );
  assert.deepEqual(cards()[0]!.paths, ["art0", "art1", "art2", "art3"]);
  assert.deepEqual(cards()[1]!.paths, ["top"]);
  assert.ok(cards().every((c) => c.shortcut));
  act(() => cards()[0]!.onPress());
  assert.equal(harness.openedMix, "followed-artists");
  act(() => cards()[1]!.onPress());
  assert.equal(harness.openedSmart, "releases-for-you");
  cards()[0]!.onLongPress();
  assert.equal(harness.followedMenu, harness.followed);
  delete harness.openedMix;
  delete harness.openedSmart;
  delete harness.followedMenu;
  const selecting = {
    home,
    children: createElement(HomeSection, {
      id: "artist-mixes",
      home,
      selection: { selecting: true, isChecked: () => false } as never,
    }),
  };
  act(() => tree.update(createElement(HomeDiscoverRowsProvider, selecting)));
  assert.ok(
    cards()
      .slice(0, 2)
      .every((c) => c.unavailable && !c.onLongPress),
  );
  act(() => {
    cards()[0]!.onPress();
    cards()[1]!.onPress();
  });
  assert.equal(harness.openedSmart, undefined);
  assert.equal(harness.openedMix, undefined);
  harness.followed = [];
  harness.artistMixes = { kind: "hidden", failed: false };
  redraw();
  assert.deepEqual(
    cards().map((c) => c.name),
    ["New releases mix"],
  );
  assert.equal(harness.offered.has("artist-mixes"), false);
  delete harness.releaseList;
  harness.artistMixes = { kind: "empty", failed: true };
  harness.followed = [{ artworkUrl: "only" }];
  redraw();
  assert.deepEqual(
    cards().map((c) => c.name),
    ["Followed artists mix"],
  );
  harness.followed = [];
  harness.artistMixes = { kind: "hidden", failed: false };
  redraw();
  assert.equal(cards().length, 0);
});

test("a migrated Playlists shelf opens the personal tab and does not repeat elsewhere on Home", (t) => {
  const clock = frameClock();
  const previous = harness.artistMixes;
  let tree!: ReactTestRenderer;
  t.after(() => {
    act(() => tree?.unmount());
    clock.restore();
    harness.artistMixes = previous;
    harness.playlists = [];
    delete harness.firstSources;
    delete harness.followed;
  });
  harness.firstSources = ["from-your-library"];
  harness.playlists = personalPlaylists(1);
  harness.followed = [{ artworkUrl: "first" }];
  harness.artistMixes = { kind: "hidden", failed: false };
  act(() => {
    tree = create(renderDiscoverRow("artist-mixes"));
  });
  const visibleCard = () =>
    tree.root.findByProps({ importantForAccessibility: "auto" }).findByType("PlaylistCard" as never)
      .props.name;
  assert.equal(visibleCard(), "Playlist 0");
  act(() => harness.lastScrollHandler!({ contentOffset: { x: 0 } }));
  assert.equal(visibleCard(), "Followed artists mix");
});

test("Library keeps its single cover row and migrated smart-first order", (t) => {
  let tree!: ReactTestRenderer;
  t.after(() => {
    act(() => tree?.unmount());
    harness.playlists = [];
    delete harness.smart;
    delete harness.firstSources;
  });
  harness.firstSources = ["made-for-you"];
  harness.playlists = personalPlaylists(1);
  harness.smart = [{ id: "just-arrived", paths: [], count: 4 }];
  act(() => {
    tree = create(createElement(HomeSection, { id: "made-for-you", home, compact: true }));
  });
  const cards = tree.root.findByType("CoverRow" as never).findAllByType("PlaylistCard" as never);
  assert.equal(cards.length, 2);
  assert.equal(cards[0]!.props.detail, "Added this week");
  assert.equal(cards[1]!.props.name, "Playlist 0");
  assert.ok(cards.every((card) => !card.props.shortcut));
});

test("Most played switches vertical lists without moving the next shelf or redrawing the queue", () => {
  const clock = frameClock();
  const scale = harness.fontScale;
  const width = harness.width;
  harness.width = 360;
  const before = harness.magicQueue;
  harness.fontScale = 1.5;
  harness.magicQueue = { shown: { kind: "pages", pages: initialPages }, refresh: () => {} };
  harness.ranking = {
    albums: Array.from({ length: 7 }, (_, id) => ({
      item: { id, name: "Album " + id },
      countedPlays: 12 - id,
    })),
    artists: [{ item: { id: 1, name: "Alice" }, countedPlays: 17 }],
  };
  const data = {
    mostPlayed: [{} as never, {} as never],
    favorites: [{ source: "stream" as const, song: streamSong("x", "Favorite") }],
  };
  let tree!: ReactTestRenderer;
  try {
    act(() => {
      const props = {
        home: data,
        children: [
          createElement(HomeSection, { id: "most-played", key: "ranking", home: data }),
          createElement(HomeSection, { id: "magic-queue", key: "queue", home: data }),
        ],
      };
      tree = create(createElement(HomeDiscoverRowsProvider, props));
    });
    clock.drain();
    const control = () => tree.root.findByType(UnderlinedTabs);
    const initial = control();
    const strip = initial.findByType("TabStrip" as never);
    const targets = strip.findAllByType("Press" as never);
    assert.equal(targets[0]!.props.style.paddingRight + targets[1]!.props.style.paddingLeft, 24);
    assert.equal(strip.props.accessibilityLabel, "Most played");
    assert.equal(targets.length, 4);
    const queueRenders = totalRenders();
    const mounted = harness.scrollViewsMounted;
    const titled = () =>
      tree.root
        .findAllByType("TitledSection" as never)
        .find((node) => node.props.title === "Most played")!;
    const heading = titled();
    assert.ok(queueRenders > 0);
    const selection = heading.findByType("mixed-songs" as never).props.selection;
    for (const [tab, type] of [
      ["albums", "album-rows"],
      ["artists", "artist-rows"],
      ["favorites", "mixed-songs"],
      ["songs", "mixed-songs"],
    ] as const) {
      act(() => control().props.onSelect(tab));
      assert.equal(control(), initial);
      assert.equal(titled(), heading);
      assert.equal(control().props.selected, tab);
      const row = heading.findByType(type as never);
      assert.equal(row.props.selection, selection);
      assert.equal(heading.findAllByType("album-shelf" as never).length, 0);
      assert.equal(heading.findAllByType("artist-shelf" as never).length, 0);
      assert.ok(
        heading
          .findAllByType("view" as never)
          .some((view) => view.props.style?.minHeight === 5 * twoLineRowHeight(harness.fontScale)),
      );
      if (tab === "albums") {
        assert.equal(row.props.albums.length, 5);
        assert.equal(row.props.detail(row.props.albums[0]), "12");
      }
      if (tab === "artists") assert.equal(row.props.detail(row.props.artists[0]), "17");
      if (tab === "songs" || tab === "favorites") {
        assert.equal(row.props.limit, 5);
        assert.equal(row.props.immediate, true);
        assert.equal(row.props.context.id, tab === "songs" ? "most-played" : "favorites");
        assert.equal(row.props.plays?.({ playCount: 42 }), tab === "songs" ? 42 : undefined);
      }
      act(() => heading.props.action.onPress());
      if (tab === "favorites") assert.equal(harness.route, "/library/favorites");
      else assert.deepEqual(harness.stats, [tab, "all"]);
      clock.drain();
      assert.equal(totalRenders(), queueRenders);
      assert.equal(harness.scrollViewsMounted, mounted);
    }
  } finally {
    act(() => tree?.unmount());
    clock.restore();
    harness.magicQueue = before;
    harness.width = width;
    harness.fontScale = scale;
    delete harness.ranking;
    delete harness.route;
    delete harness.stats;
  }
});

test("Library artist mixes still open the mix page without starting playback", () => {
  const previous = harness.artistMixes;
  const mixes = artistMixes(1);
  let tree!: ReactTestRenderer;
  try {
    harness.artistMixes = { kind: "mixes", failed: false, updating: false, mixes };
    act(() => {
      tree = create(createElement(HomeSection, { id: "artist-mixes", home, compact: true }));
    });
    const card = tree.root.findByType("PlaylistCard" as never);
    assert.equal(card.props.shortcut, false);
    act(() => card.props.onPress());
    assert.equal(harness.openedMix, mixes[0]!.id);
  } finally {
    act(() => tree?.unmount());
    delete harness.openedMix;
    harness.artistMixes = previous;
  }
});

test("adding and removing pages keeps Magic Queue's first grid and scroll view mounted", () => {
  const clock = frameClock();
  const previous = harness.magicQueue;
  const pages = [makePage(0), makePage(1)];
  const row = (count: number) => {
    harness.magicQueue = { ...previous, shown: { kind: "pages", pages: pages.slice(0, count) } };
    return renderDiscoverRow("magic-queue");
  };
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(row(1));
  });
  try {
    clock.drain();
    const first = tree.root.findAllByType("SongCard" as never)[0]!;
    const mounts = harness.scrollViewsMounted;
    for (const count of [2, 1, 2]) {
      act(() => tree.update(row(count)));
      assert.equal(harness.scrollViewsMounted, mounts);
      assert.equal(tree.root.findAllByType("SongCard" as never)[0], first);
      assert.equal(tree.root.findAllByProps({ accessibilityRole: "adjustable" }).length, count - 1);
    }
  } finally {
    act(() => tree.unmount());
    harness.magicQueue = previous;
    clock.restore();
  }
});

test("empty mixes close only after both mixes and playlists are gone", () => {
  const saved = harness.artistMixes;
  const personal = harness.playlists;
  let tree!: ReactTestRenderer;
  const row = () => renderDiscoverRow("artist-mixes");
  harness.playlists = personalPlaylists(1);
  harness.artistMixes = { kind: "skeleton", failed: false };
  act(() => {
    tree = create(row());
  });
  try {
    const contents = () =>
      tree.root.findAll(
        (node) =>
          node.type === ("AnimatedView" as never) &&
          node.props.layout === undefined &&
          typeof node.props.exiting === "function",
      );
    assert.equal(contents().length, 1);
    harness.artistMixes = { kind: "hidden", failed: false };
    act(() => tree.update(row()));
    assert.equal(contents().length, 1);
    harness.playlists = [];
    act(() => harness.redrawPlaylists!());
    assert.equal(contents().length, 0);
  } finally {
    act(() => tree.unmount());
    harness.artistMixes = saved;
    harness.playlists = personal;
  }
});
