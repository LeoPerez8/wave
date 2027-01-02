import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement, type Context } from "react";
import type { SharedValue } from "react-native-reanimated";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { PlaybackState } from "../playback/playbackStores.ts";
import { CLOSED_CATCH_UP_MS } from "./closedFollow.ts";
import {
  iconStubs,
  loadWithStubs,
  nativeStubs,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";

// What a song change renders in the closed Now Playing's player (#1547): zero renders of
// PlayerView when playback, queue, queueTracks, network signal, star lookup and adder changes
// happen while closed, then one catch-up render once playback is quiet (#2237); opening shows
// the new song immediately without flashing the old cover or animating stale transitions.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
mock.timers.enable({ apis: ["setTimeout"] });

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const react = JSON.stringify(import.meta.resolve("react"));

interface Store<T> {
  state: T;
  listeners: Set<() => void>;
}

interface Scope {
  renders: Record<string, number>;
  shown: Record<string, unknown>;
  /** Which Now Playing screen is in front (`PartyCoverScreen`). */
  coverScreen?: Context<"player" | "queue">;
  /** Whether each of the player's fades moves, by what it holds. */
  fades: Record<string, unknown>;
  sheetShown: boolean;
  sheetListeners: Set<() => void>;
  playback: Store<PlaybackState>;
  queue: Store<{ entries: { key: string; trackId: string }[]; index: number; context: unknown }>;
  queueTracks: Store<Map<string, Record<string, unknown>>>;
  networkSignal: Store<{ signal: "playing" | "slow" | "offline" | "back"; backOnline: boolean }>;
  starLookup: Store<Record<string, unknown>>;
  favorites: Store<Set<number>>;
}

const SCOPE_KEY = "__waveClosedPlayerRenders";
const idle: PlaybackState = {
  status: "idle",
  isPlaying: false,
  playWhenReady: false,
  waitingForConnection: false,
  waitRanOut: false,
  item: null,
  error: null,
  errorCode: null,
  loadingSince: null,
};

const scope = (): Scope => {
  const global = globalThis as unknown as Record<string, Scope | undefined>;
  return (global[SCOPE_KEY] ??= {
    renders: {},
    shown: {},
    fades: {},
    sheetShown: false,
    sheetListeners: new Set(),
    playback: { state: idle, listeners: new Set() },
    queue: { state: { entries: [], index: -1, context: null }, listeners: new Set() },
    queueTracks: { state: new Map(), listeners: new Set() },
    networkSignal: { state: { signal: "playing", backOnline: false }, listeners: new Set() },
    starLookup: { state: {}, listeners: new Set() },
    favorites: { state: new Set(), listeners: new Set() },
  });
};
scope();
const shared = `globalThis.${SCOPE_KEY}`;
const count = (name: string) =>
  `(${shared}.renders[${name}] = (${shared}.renders[${name}] ?? 0) + 1)`;

const storeAdapter = (field: string) => `
  const store = ${shared}.${field};
  const subscribe = (listener) => { store.listeners.add(listener); return () => store.listeners.delete(listener); };
  const get = () => store.state;
`;

const [{ PlayerView }, { CoverPress }] = await loadWithStubs<
  [typeof import("./PlayerView.tsx"), typeof import("./CoverPress.tsx")]
>([import.meta.resolve("./PlayerView.tsx"), import.meta.resolve("./CoverPress.tsx")], {
  ...nativeStubs(),
  "@/motion/Liquid": stubModule(`
    export const LiquidSwap = ({ children, fill, order }) => {
      globalThis.${SCOPE_KEY}.shown.playerCoverFill = fill;
      globalThis.${SCOPE_KEY}.shown.coverOrder = order;
      return children;
    };
  `),
  "@/motion/Crossfade": stubModule(`
    export const Crossfade = ({ active, swapKey, children }) => {
      globalThis.${SCOPE_KEY}.fades[swapKey] = active;
      return children ?? null;
    };
  `),
  "./albumDeparture": stubModule(
    "export const AlbumDeparture = () => null, flyToAlbum = () => {};",
  ),
  "./playerCarry": stubModule("export const Carried = ({ children }) => children;"),
  "./ArtistStack": stubModule("export const ArtistStack = ({fallback}) => fallback;"),
  "@/playback/actions": stubModule(`export const togglePlayPause = () => {};`),
  "@/playback/holdPlayingActions": stubModule(
    `export const holdPlayingActionsWithoutSlots = () => {};`,
  ),
  "@/party/party": stubModule(`
      import { createContext } from ${react};
      export const PartyCoverScreen = createContext("player");
      ${shared}.coverScreen = PartyCoverScreen;
      export const useParty = () => null;
    `),
  "react-native-reanimated": stubModule(`
      import { useState, createElement } from ${react};
      export const LayoutAnimationConfig = ({children}) => children;
      export const Easing = { out: x => x, exp: x => x };
      export const ReduceMotion = { Never: "never" };
      export const FadeIn = undefined, FadeOut = undefined;
      export class Keyframe { duration() { return this; } reduceMotion() { return this; } }
      export const useReducedMotion = () => !!${shared}.shown.reduced;
      export const useSharedValue = (initial) => useState(() => {
        let v = initial;
        return { get: () => v, set: (n) => { v = n; } };
      })[0];
      export const useAnimatedStyle = (fn) => fn();
      export const withTiming = (value) => {
        globalThis.__waveTimedAnimations = (globalThis.__waveTimedAnimations ?? 0) + 1;
        return value;
      };
      export const withSpring = (value) => value;
      const View = (props) => createElement("view", props);
      export default { View };
    `),
  "expo-image": stubModule(`
      import { createElement } from ${react};
      export const Image = (props) => {
        ${shared}.shown.image = {
          uri: props.source?.uri ?? null,
          transition: props.transition,
          recyclingKey: props.recyclingKey,
          cachePolicy: props.cachePolicy,
        };
        return createElement("image", props);
      };
    `),
  ...iconStubs({
    IconChevronRight: "chevron",
    IconMusic: "music",
    IconStar: "star",
    IconStarFilled: "starFilled",
  }),
  "@/lib/renderCost": stubModule(`export const useRenderCost = () => {};`),
  "@/lib/timing": stubModule(
    `export const beginTiming = () => 0; export const activeTiming = () => null; export const noteTimingLinkFailure = () => {};`,
  ),
  "@/perf/perf": stubModule(`export const useRenderCount = (name) => { ${count("name")}; };`),
  "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${core};
      const localisation = { language: "en", strings: catalogueOf("en") };
      export const useLocalisation = () => localisation;
    `),
  "@/catalog/grid": stubModule(`export const CELL = 8, grid = { row: 56 };`),
  "@/catalog/WavyUnderline": stubModule(`
      export const HELD_UP_EASE_MS = 1000;
      export const useHeldUpTitleStyle = (_tone, heldUp, shown = true) => {
        ${shared}.shown.titleHeldUp = { heldUp, shown };
        return {};
      };
    `),
  "@/catalog/MemberCircle": stubModule(`export const MemberCircle = () => null;`),
  "@/catalog/songArtwork": stubModule(`export const useSongArtwork = () => undefined;`),
  "@/components/Text": stubModule(`
      export const Text = ({ children }) => { ${shared}.shown.notice = children; return null; };
    `),
  "@/components/IconButton": stubModule(`
      export const IconButton = ({ children, label, onPress, accessibilityState }) => {
        if (accessibilityState?.selected !== undefined) ${shared}.shown.toggle = onPress;
        ${shared}.shown.iconLabels = [...(${shared}.shown.iconLabels ?? []), label];
        return typeof children === "function" ? children("#fff") : null;
      };
    `),
  "@/motion/Press": stubModule(
    `export const Press = ({children, onPress}) => { if(onPress) ${shared}.shown.press = onPress; return children; };`,
  ),
  "@/library/pageOpening": stubModule(
    `export const openStreamedSongAlbum = (song, album) => { ${shared}.shown.openedAlbum = [song.videoId, album]; };`,
  ),
  "@/library/ArtistChoice": stubModule(
    `export const followArtistLink = () => {}, followStreamedArtistLink = () => {};`,
  ),
  "@/library/favorites": stubModule(`
      import { useSyncExternalStore } from ${react};
      ${storeAdapter("favorites")}
      export const subscribeSongStars = subscribe;
      export const scopedSongStarredNow = (id) => id !== null && get().has(id);
      export const useScopedSongStarred = (id, _video, _saved, active = true) => {
        const sub = active ? subscribe : () => () => {};
        return useSyncExternalStore(sub, () => id !== null && get().has(id));
      };
    `),
  "@/library/hooks": stubModule(`export const useLinkRows = () => ({});`),
  "@/library/LibraryStore": stubModule(`export const LibraryStore = { use: () => null };`),
  "@/library/runtime": stubModule(`export const appRuntime = { runPromise: async () => null };`),
  "@/library/routes": stubModule(
    `export const openAlbum = () => {}; export const useCurrentPath = () => "/";`,
  ),
  "@/overlay/alert": stubModule(`export const showError = () => {};`),
  "@/settings/coverGestures": stubModule(`export const useCoverGestures = () => false;`),

  "@/settings/ytMusic": stubModule(
    `export const useYtMusicEnabled = () => !${shared}.shown.ytMusicOff;`,
  ),
  "@/theme/useThemeColor": stubModule(
    `export const useThemeColor = (names) => Array.isArray(names) ? names.map(() => "#ffffff") : "#ffffff";`,
  ),
  "@/ytmusic/streamedArtist": stubModule(`export const useStreamedArtistLink = () => undefined;`),
  "@/collaboration/queueAdders": stubModule(
    `const empty = { byKey: new Map() }; export const useQueueAdders = () => empty;`,
  ),
  "@/playback/Player": stubModule(`
      ${storeAdapter("playback")}
      export const playbackState = { get, subscribe };
    `),
  "@/playback/Queue": stubModule(`
      ${storeAdapter("queue")}
      export const queueState = { get, subscribe };
    `),
  "@/playback/queueTracks": stubModule(`
      ${storeAdapter("queueTracks")}
      export const queueTracks = { get, subscribe };
    `),
  "@/playback/hooks": stubModule(`
      import { useSyncExternalStore } from ${react};
      ${storeAdapter("queue")}
      export const useCurrentTrackId = () =>
        useSyncExternalStore(subscribe, () => {
          const q = get();
          return q.entries[q.index]?.trackId ?? null;
        });
      export const useQueueContext = () =>
        useSyncExternalStore(subscribe, () => get().context);
    `),
  "@/playback/networkSignal": stubModule(`
      import { useSyncExternalStore } from ${react};
      ${storeAdapter("networkSignal")}
      export const networkSignalState = { get, subscribe };
      export const useNetworkSignal = () => useSyncExternalStore(subscribe, get);
    `),
  "./Marquee": stubModule(`
      const group = { still: true, plan: null, clock: { get: () => 0 }, report: () => {} };
      export const useMarqueeGroup = (texts) => { ${shared}.shown.marquee = texts; return group; };
      export const MarqueeText = ({ text, index }) => { ${shared}.shown[\`line\${index}\`] = text; return null; };
    `),
  "./openRelated": stubModule(`export const openRelated = () => {};`),
  "./artistLink": stubModule(
    `export const nowPlayingLibraryArtistLink = () => ({ open: () => {} });`,
  ),
  "./hooks": stubModule(`
      import { useSyncExternalStore } from ${react};
      ${storeAdapter("queueTracks")}
      export const usePlayingYtSong = (trackId, shown = true) =>
        useSyncExternalStore(
          shown ? subscribe : () => () => {},
          () => (trackId === null ? null : (get().get(trackId)?.ytSong ?? null)),
        );
    `),
  "./playingSong": stubModule(`
      import { useSyncExternalStore } from ${react};
      ${storeAdapter("starLookup")}
      export const nowPlayingSongActions = { star: async () => {} };
      export const songActionFailed = () => {};
      export const usePlayingSongTarget = (trackId, song) =>
        trackId === null ? null : { trackId, song };
      export const usePlayingStarAnswer = (target, shown = true) =>
        useSyncExternalStore(
          shown ? subscribe : () => () => {},
          () => (target === null ? undefined : get()[target.trackId]),
        );
    `),
  "./sheet": stubModule(`
      import { useSyncExternalStore } from ${react};
      export const closeNowPlaying = () => {}, closeNowPlayingForLink = (open) => open();
      export const failNowPlayingLink = () => {}, revealNowPlayingLink = () => {};
      export const useNowPlayingShown = () =>
        useSyncExternalStore(
          (l) => { ${shared}.sheetListeners.add(l); return () => ${shared}.sheetListeners.delete(l); },
          () => ${shared}.sheetShown,
        );
    `),
  "./playerMorph": stubModule(`
    export const MorphingPart = ({ children }) => children;
    export const ArrivingPart = MorphingPart;
    export const CoverShadow = () => null, useSongDrawn = () => {}, useCoverDrawn = () => () => {}, useTurnsToQueue = () => {};
    export const useCoverCorner = () => ({});
  `),
});

const song = (id: string): NonNullable<PlaybackState["item"]> => ({
  id,
  title: `Song ${id}`,
  artist: `Artist ${id}`,
  album: `Album ${id}`,
  artworkUri: `file:///covers/${id}.jpg`,
});

const emit = <T>(store: Store<T>, next: T): void => {
  store.state = next;
  for (const listener of store.listeners) listener();
};

const setSheetShown = (next: boolean): void => {
  scope().sheetShown = next;
  for (const listener of scope().sheetListeners) listener();
};

const entries = [
  { key: "a", trackId: "1" },
  { key: "b", trackId: "2" },
  { key: "c", trackId: "yt:vidC" },
];

const playerProps = (id: string) => ({ item: song(id), details: null });

test("closed, song changes across playback, queue, queueTracks, network signal, stars and adders render PlayerView zero times (#1547)", async () => {
  const s = scope();
  s.sheetShown = false;
  s.playback.state = {
    ...idle,
    status: "ready",
    isPlaying: true,
    playWhenReady: true,
    item: song("a"),
  };
  s.queue.state = { entries, index: 0, context: { kind: "allSongs" } };
  s.queueTracks.state = new Map([["yt:vidC", { id: "yt:vidC", thumbPath: "file:///thumbC.jpg" }]]);
  s.networkSignal.state = { signal: "playing", backOnline: false };
  s.starLookup.state = {};
  s.favorites.state = new Set();

  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(PlayerView, playerProps("a")));
  });
  try {
    s.renders = {};
    assert.equal(s.starLookup.listeners.size, 0, "closed, no starLookup listener");
    assert.equal(s.favorites.listeners.size, 0, "closed, no favorites listener");

    // Song changes to b, then to streamed c, plus playback failure and signal changes.
    await act(() => {
      emit(s.playback, { ...s.playback.state, item: song("b") });
      emit(s.queue, { entries, index: 1, context: { kind: "allSongs" } });
      emit(s.networkSignal, { signal: "slow", backOnline: false });
      emit(s.starLookup, { "2": { track: null, favorite: true, favoriteWithoutFile: false } });
      emit(s.favorites, new Set([2]));
      emit(s.playback, { ...s.playback.state, status: "idle", error: "boom", errorCode: null });
      emit(s.queue, {
        entries: [{ key: "c", trackId: "yt:vidC" }],
        index: 0,
        context: { kind: "allSongs" },
      });
      emit(
        s.queueTracks,
        new Map([["yt:vidC", { id: "yt:vidC", thumbPath: "file:///thumbC2.jpg" }]]),
      );
    });
    assert.equal(
      s.renders.PlayerView,
      undefined,
      "closed PlayerView renders zero times on song changes",
    );
    await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS));
    assert.equal(s.renders.PlayerView, 1, "then catches up once, out of sight");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("opening after a song change shows the new song with no cover transition and snaps network signal look", async () => {
  const s = scope();
  s.sheetShown = false;
  s.playback.state = {
    ...idle,
    status: "ready",
    isPlaying: true,
    playWhenReady: true,
    item: song("a"),
  };
  s.queue.state = { entries, index: 0, context: { kind: "allSongs" } };
  s.networkSignal.state = { signal: "playing", backOnline: false };

  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(PlayerView, playerProps("a")));
  });
  try {
    // While closed, song changes to b and network goes offline.
    await act(() => {
      emit(s.playback, { ...s.playback.state, item: song("b") });
      emit(s.queue, { entries, index: 1, context: { kind: "allSongs" } });
      emit(s.networkSignal, { signal: "offline", backOnline: false });
    });
    s.renders = {};
    s.shown = {};
    resetTimedAnimations();

    // The opening commit takes the new song directly.
    await act(() => {
      setSheetShown(true);
      renderer!.update(createElement(PlayerView, playerProps("b")));
    });
    assert.equal(s.shown.playerCoverFill, true, "PlayerView opts into filling the cover frame");
    assert.equal(s.shown.line0, "Song b");
    assert.equal(s.shown.line1, "Artist b");
    assert.equal(s.shown.line2, "Album b");
    const image = s.shown.image as { uri: string; transition: number; recyclingKey: string };
    assert.equal(image.uri, "file:///covers/b.jpg");
    assert.equal(
      image.transition,
      0,
      "catching up on open draws the new cover immediately without fade-in",
    );
    assert.equal(
      image.recyclingKey,
      "file:///covers/b.jpg",
      "recyclingKey prevents previous cover flash",
    );
    assert.equal(
      timedAnimations(),
      0,
      "opening snaps held-up saturation/brightness without animating from stale state",
    );
    assert.deepEqual(s.shown.titleHeldUp, { heldUp: true, shown: true });
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a Library song's full-size cover has the mini player's picture of it under it (#3358)", async () => {
  const s = scope();
  const kept = `content://dev.leoperez.wave.artwork/${"a".repeat(40)}`;
  const item = { ...song("a"), artworkUri: kept };
  s.playback.state = { ...idle, status: "ready", item };
  s.queue.state = { entries, index: 0, context: { kind: "allSongs" } };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(PlayerView, { ...playerProps("a"), item }));
  });
  try {
    assert.deepEqual(
      renderer!.root
        .findAllByType("image" as never)
        .map((image) => (image.props["source"] as { uri: string }).uri),
      [kept.replace("artwork/", "artwork/thumbnail/"), kept],
    );
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a song change shows the next song's star at once, and a tap still fades it (#3358)", async () => {
  const s = scope();
  s.sheetShown = true;
  s.shown = {};
  s.playback.state = { ...idle, status: "ready", isPlaying: true, item: song("a") };
  s.queue.state = { entries, index: 0, context: { kind: "allSongs" } };
  s.starLookup.state = {};
  s.favorites.state = new Set([1]);
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(PlayerView, playerProps("a")));
  });
  const stars = () =>
    renderer!.root
      .findAll((node) => ["star", "starFilled"].includes(String(node.type)))
      .map((node) => String(node.type));
  try {
    assert.deepEqual(stars(), ["starFilled"]);
    await act(() => {
      emit(s.queue, { entries, index: 1, context: { kind: "allSongs" } });
      renderer!.update(createElement(PlayerView, playerProps("b")));
    });
    assert.deepEqual(stars(), ["star"], "nothing of the last song's star is left over it");
    await act(() => emit(s.favorites, new Set([1, 2])));
    assert.deepEqual(stars(), ["star", "starFilled"], "the same song's star fades");
  } finally {
    s.favorites.state = new Set();
    await act(() => renderer?.unmount());
  }
});

test("shown, the player shows why playback stopped in the album's place", async () => {
  const s = scope();
  s.sheetShown = true;
  s.shown = {};
  s.playback.state = {
    ...idle,
    status: "ready",
    isPlaying: true,
    playWhenReady: true,
    item: song("a"),
  };
  s.queue.state = { entries, index: 0, context: { kind: "allSongs" } };
  s.networkSignal.state = { signal: "playing", backOnline: false };

  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(PlayerView, playerProps("a")));
  });
  try {
    assert.equal(s.shown.line2, "Album a");
    await act(() => {
      emit(s.playback, { ...s.playback.state, status: "idle", error: "boom", errorCode: null });
    });
    assert.ok(typeof s.shown.notice === "string" && s.shown.notice.length > 0);
    const image = renderer!.root.findByType("image" as never);
    delete s.shown.line2;
    await act(() => emit(s.playback, { ...s.playback.state, status: "ready", error: null }));
    assert.equal(s.shown.line2, "Album a");
    assert.equal(renderer!.root.findByType("image" as never), image);
    assert.ok(
      renderer!.root.findAll((node) => typeof node.type === "string" && !!node.props.entering)
        .length > 0,
    );
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a requested fill briefly shows five sparks, a saved star and reduced motion show none", async () => {
  const s = scope();
  s.sheetShown = true;
  s.shown = {};
  s.starLookup.state = {};
  s.favorites.state = new Set([1]);
  s.queue.state = { entries, index: 0, context: { kind: "allSongs" } };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(PlayerView, playerProps("a")));
  });
  const sparks = () =>
    renderer!.root.findAll(
      (node) => node.type === ("view" as never) && node.props.style?.backgroundColor === "#fff",
    ).length;
  const tap = async (filled: boolean) => {
    await act(() => {
      (s.shown.toggle as () => void)();
      emit(s.favorites, new Set(filled ? [1] : []));
    });
  };
  try {
    assert.equal(sparks(), 0);
    await tap(false);
    assert.equal(sparks(), 0);
    await tap(true);
    assert.equal(sparks(), 5);
    await act(() => mock.timers.tick(800));
    assert.equal(sparks(), 0);
    s.shown.reduced = true;
    await tap(false);
    await tap(true);
    assert.equal(sparks(), 0);
  } finally {
    await act(() => renderer?.unmount());
  }
});
test("a cover double-tap bursts even for an existing favorite, then hides with the cover", async () => {
  const s = scope();
  s.shown = {};
  const props = {
    step: { get: () => 1, set: () => {} } as unknown as SharedValue<number>,
    size: 336,
    shown: true,
    heldUp: false,
    starred: true,
    canStar: true,
    addFavorite: () => assert.fail("already a favorite"),
    children: null,
  };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(CoverPress, props));
  });
  const rays = () =>
    renderer!.root.findAll(
      (node) => node.type === ("view" as never) && node.props.style?.backgroundColor === "#ffffff",
    ).length;
  const tap = () => (s.shown.press as () => void)();
  try {
    await act(tap);
    assert.equal(rays(), 0);
    await act(tap);
    assert.equal(rays(), 15);
    await act(() => renderer!.update(createElement(CoverPress, { ...props, shown: false })));
    assert.equal(rays(), 0);
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a stream shows the list thumbnail under its full-size cover before caching", async () => {
  const s = scope();
  s.sheetShown = true;
  s.queue.state = { entries, index: 1, context: { kind: "allSongs" } };
  s.queueTracks.state = new Map([
    ["yt:vidC", { id: "yt:vidC", thumbPath: null, ytSong: { videoId: "vidC", artworkUrl: null } }],
  ]);
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(createElement(PlayerView, playerProps("c")));
  });
  try {
    const images = renderer.root.findAllByType("image" as never);
    assert.deepEqual(
      images.map((image) => image.props.source.uri),
      ["https://i.ytimg.com/vi/vidC/mqdefault.jpg", "file:///covers/c.jpg"],
    );
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a streamed song's album line opens its album, and is plain text with no album page to open (#3293)", async () => {
  const s = scope();
  s.sheetShown = true;
  s.playback.state = { ...idle, status: "ready", item: song("c") };
  s.queue.state = { entries, index: 2, context: { kind: "allSongs" } };
  const tapAlbum = async (albumId: string | null, ytMusicOff = false) => {
    s.shown = { ytMusicOff };
    s.queueTracks.state = new Map([
      ["yt:vidC", { id: "yt:vidC", ytSong: { videoId: "vidC", artworkUrl: null, albumId } }],
    ]);
    let renderer!: ReactTestRenderer;
    await act(() => {
      renderer = create(createElement(PlayerView, playerProps("c")));
    });
    try {
      const link = renderer.root.findAll(
        (node) =>
          node.props.accessibilityRole === "link" && node.props.accessibilityLabel === "Album c",
      )[0];
      await act(() => link?.props.onPress());
      return s.shown.openedAlbum;
    } finally {
      await act(() => renderer.unmount());
    }
  };
  assert.deepEqual(await tapAlbum("MPREb_c"), ["vidC", "MPREb_c"]);
  assert.equal(await tapAlbum(null), undefined);
  assert.equal(await tapAlbum("MPREb_c", true), undefined);
});

/** Now Playing open on song a, playing. */
const openOnSongA = async () => {
  const s = scope();
  s.sheetShown = true;
  s.shown = {};
  s.fades = {};
  const item = song("a");
  s.playback.state = { ...idle, status: "ready", isPlaying: true, playWhenReady: true, item };
  s.queue.state = { entries, index: 0, context: { kind: "allSongs" } };
  s.networkSignal.state = { signal: "playing", backOnline: false };
  s.starLookup.state = {};
  s.favorites.state = new Set();
  const player = createElement(PlayerView, { item, details: null });
  const on = (screen: "player" | "queue") =>
    createElement(s.coverScreen!.Provider, { value: screen }, player);
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(on("player"));
  });
  s.renders = {};
  return {
    s,
    renderer,
    turnTo: (screen: "player" | "queue") => act(() => renderer.update(on(screen))),
  };
};

test("a turn to the Queue and back renders the fades and not the player (#3451)", async () => {
  const { s, renderer, turnTo } = await openOnSongA();
  try {
    assert.equal(s.fades["a"], true);
    await turnTo("queue");
    assert.equal(s.fades["a"], false, "behind the Queue the next song just lands");
    assert.equal(s.fades["none"], false);
    await turnTo("player");
    assert.equal(s.fades["a"], true);
    assert.equal(s.renders.PlayerView ?? 0, 0);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("what the player doesn't show of playback, the network or the queue renders it zero times (#3451)", async () => {
  const { s, renderer } = await openOnSongA();
  const rendersFor = async (change: () => void) => {
    s.renders = {};
    await act(change);
    return s.renders.PlayerView ?? 0;
  };
  const report = (change: Partial<PlaybackState>) => () =>
    emit(s.playback, { ...s.playback.state, ...change });
  try {
    const counts = {
      pause: await rendersFor(report({ isPlaying: false, playWhenReady: false })),
      play: await rendersFor(report({ isPlaying: true, playWhenReady: true })),
      buffering: await rendersFor(report({ status: "buffering", loadingSince: 1 })),
      ready: await rendersFor(report({ status: "ready", loadingSince: null })),
      backOnline: await rendersFor(() =>
        emit(s.networkSignal, { signal: "playing", backOnline: true }),
      ),
      songAddedBefore: await rendersFor(() =>
        emit(s.queue, {
          ...s.queue.state,
          entries: [{ key: "z", trackId: "9" }, ...entries],
          index: 1,
        }),
      ),
    };
    assert.deepEqual(counts, {
      pause: 0,
      play: 0,
      buffering: 0,
      ready: 0,
      backOnline: 0,
      songAddedBefore: 0,
    });
    assert.equal(s.shown.coverOrder, 1, "the cover still knows its place in the queue");
    // What it shows still renders it.
    assert.equal(
      await rendersFor(() => emit(s.networkSignal, { signal: "slow", backOnline: false })),
      1,
    );
    assert.equal(await rendersFor(report({ status: "idle", error: "boom" })), 1);
    assert.ok(typeof s.shown.notice === "string" && s.shown.notice.length > 0);
  } finally {
    await act(() => renderer.unmount());
  }
});
