import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { PlaybackState } from "../playback/playbackStores.ts";
import {
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

// A song change doesn't render the closed Now Playing's player in its own commit (#1547): the
// player follows the playing song from what the sheet hands it, not from the playback and queue
// stores, so the sheet can hand it the new song later, at a lower priority.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));
const reanimated = JSON.stringify(countingReanimated);

type Item = NonNullable<PlaybackState["item"]>;
interface Store<T> {
  state: T;
  listeners: Set<() => void>;
}
/** What the stubs count and hold: renders by name, what the player last showed, and the stores. */
interface Scope {
  renders: Record<string, number>;
  shown: Record<string, unknown>;
  /** Whether Now Playing is shown, as the sheet stub reports it. */
  sheetShown: boolean;
  playback: Store<PlaybackState>;
  queue: Store<{ entries: { key: string; trackId: string }[]; current: number }>;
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
    sheetShown: false,
    playback: { state: idle, listeners: new Set() },
    queue: { state: { entries: [], current: -1 }, listeners: new Set() },
  });
};
scope();
const shared = `globalThis.${SCOPE_KEY}`;
const count = (name: string) =>
  `(${shared}.renders[${name}] = (${shared}.renders[${name}] ?? 0) + 1)`;
const store = (name: "playback" | "queue") => `{
  get: () => ${shared}.${name}.state,
  subscribe: (listener) => {
    ${shared}.${name}.listeners.add(listener);
    return () => ${shared}.${name}.listeners.delete(listener);
  },
}`;

const [{ PlayerView }] = await loadWithStubs<[typeof import("./PlayerView.tsx")]>(
  [import.meta.resolve("./PlayerView.tsx")],
  {
    ...nativeStubs(),
    "react-native-reanimated": stubModule(`
      export * from ${reanimated};
      import Animated from ${reanimated};
      export default Animated;
      export const ReduceMotion = { Never: "never" };
    `),
    ...iconStubs({
      IconChevronRight: "chevron",
      IconMusic: "music",
      IconStar: "star",
      IconStarFilled: "starFilled",
    }),
    "expo-image": stubModule(`export const Image = "image";`),
    "@wave/client": stubModule(`export {};`),
    "@/lib/renderCost": stubModule(`export const useRenderCost = () => {};`),
    "@/perf/perf": stubModule(`export const useRenderCount = (name) => { ${count("name")}; };`),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${core};
      const localisation = { language: "en", strings: catalogueOf("en") };
      export const useLocalisation = () => localisation;
    `),
    "@/lib/timing": stubModule(`
      export const beginTiming = () => {}, activeTiming = () => null, noteTimingLinkFailure = () => {};
    `),
    "@/catalog/grid": stubModule(`export const CELL = 8;`),
    "@/catalog/WavyUnderline": stubModule(`
      export const HELD_UP_EASE_MS = 200;
      export const useHeldUpTitleStyle = () => null;
    `),
    "@/components/Text": stubModule(
      `export const Text = ({ children }) => { ${shared}.shown.notice = children; return null; };`,
    ),
    "@/components/IconButton": stubModule(`export const IconButton = () => null;`),
    "@/motion/Press": stubModule(`export const Press = ({ children }) => children;`),
    "@/library/ArtistChoice": stubModule(`
      export const followArtistLink = () => {}, followStreamedArtistLink = () => {};
    `),
    "@/library/favorites": stubModule(`export const useScopedSongStarred = () => false;`),
    "@/library/hooks": stubModule(`
      const none = { album: undefined, artist: undefined };
      export const useLinkRows = () => none;
    `),
    "@/library/LibraryStore": stubModule(`export const LibraryStore = {};`),
    "@/library/runtime": stubModule(`export const appRuntime = {};`),
    "@/library/routes": stubModule(`
      export const openAlbum = () => {};
      export const useCurrentPath = () => "/";
    `),
    "@/overlay/alert": stubModule(`export const showError = () => {};`),
    "@/playback/hooks": stubModule(`
      import { useSyncExternalStore } from ${react};
      const queue = ${store("queue")};
      export const useCurrentTrackId = () =>
        useSyncExternalStore(queue.subscribe, () => queue.get().entries[queue.get().current]?.trackId ?? null);
    `),
    "@/playback/networkSignal": stubModule(`
      const shown = { signal: "playing" };
      export const useNetworkSignal = () => shown;
    `),
    "@/playback/Player": stubModule(`export const playbackState = ${store("playback")};`),
    "@/playback/Queue": stubModule(`export const queueState = ${store("queue")};`),
    "@/playback/queueTracks": stubModule(`
      const tracks = new Map();
      export const queueTracks = { get: () => tracks, subscribe: () => () => {} };
    `),
    "@/settings/ytMusic": stubModule(`export const useYtMusicEnabled = () => true;`),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => ["#000", "#111"];`),
    "@/ytmusic/streamedArtist": stubModule(`export const useStreamedArtistLink = () => undefined;`),
    "./artistLink": stubModule(`export const nowPlayingLibraryArtistLink = () => ({ open() {} });`),
    "./CoverPress": stubModule(`export const CoverPress = ({ children }) => children;`),
    "./hooks": stubModule(`export const usePlayingYtSong = () => null;`),
    "./Marquee": stubModule(`
      export const useMarqueeGroup = () => ({});
      export const MarqueeText = ({ text, index }) => { ${shared}.shown["line" + index] = text; return null; };
    `),
    "./openRelated": stubModule(`export const openRelated = () => {};`),
    "./playingSong": stubModule(`
      export const nowPlayingSongActions = { star: async () => {} };
      export const songActionFailed = () => {};
      export const usePlayingStarAnswer = () => undefined;
      export const usePlayingSongTarget = () => null;
    `),
    "./sheet": stubModule(`
      export const closeNowPlaying = () => {}, closeNowPlayingForLink = () => {};
      export const failNowPlayingLink = () => {}, revealNowPlayingLink = () => {};
      export const useNowPlayingShown = () => ${shared}.sheetShown;
    `),
  },
);

const song = (id: string): Item => ({
  id: `item-${id}`,
  title: `Song ${id}`,
  artist: `Artist ${id}`,
  album: `Album ${id}`,
  artworkUri: `file:///covers/${id}.jpg`,
});
const entries = [
  { key: "item-a", trackId: "library:1" },
  { key: "item-b", trackId: "library:2" },
];

/** The player's store reports of a song change: the queue moves on and the player plays it. */
const songChange = async (id: string, current: number) => {
  const { playback, queue } = scope();
  await act(() => {
    queue.state = { ...queue.state, current };
    for (const listener of queue.listeners) listener();
    playback.state = { ...playback.state, item: song(id), status: "buffering" };
    for (const listener of playback.listeners) listener();
    playback.state = { ...playback.state, status: "ready", isPlaying: true };
    for (const listener of playback.listeners) listener();
  });
};

const props = (id: string, trackId: string) => ({
  item: song(id),
  details: null,
  playing: true,
  trackId,
});

test("the closed player doesn't render in a song change's own commit (#1547)", async () => {
  const { playback, queue } = scope();
  scope().sheetShown = false;
  playback.state = {
    ...idle,
    status: "ready",
    isPlaying: true,
    playWhenReady: true,
    item: song("a"),
  };
  queue.state = { entries, current: 0 };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(PlayerView, props("a", "library:1")));
  });
  try {
    scope().renders = {};
    await songChange("b", 1);
    assert.equal(scope().renders.PlayerView, undefined, "the stores' song change renders nothing");
    assert.equal(scope().shown.line0, "Song a");

    // The sheet hands it the new song: it renders once, with all of it.
    await act(() => renderer!.update(createElement(PlayerView, props("b", "library:2"))));
    assert.equal(scope().renders.PlayerView, 1);
    assert.equal(scope().shown.line0, "Song b");
    assert.equal(scope().shown.line1, "Artist b");
    assert.equal(scope().shown.line2, "Album b");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("closed, playback stopping renders nothing of the player (#1547)", async () => {
  const { playback, queue } = scope();
  scope().sheetShown = false;
  playback.state = {
    ...idle,
    status: "ready",
    isPlaying: true,
    playWhenReady: true,
    item: song("a"),
  };
  queue.state = { entries, current: 0 };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(PlayerView, props("a", "library:1")));
  });
  try {
    scope().renders = {};
    scope().shown = {};
    await act(() => {
      playback.state = { ...playback.state, status: "idle", error: "boom", errorCode: null };
      for (const listener of playback.listeners) listener();
    });
    assert.equal(scope().renders.PlayerView, undefined);
    assert.equal(playback.listeners.size, 0, "closed, the player follows no playback state");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("the player still shows why playback stopped, in the album's place", async () => {
  const { playback, queue } = scope();
  scope().sheetShown = true;
  scope().shown = {};
  playback.state = {
    ...idle,
    status: "ready",
    isPlaying: true,
    playWhenReady: true,
    item: song("a"),
  };
  queue.state = { entries, current: 0 };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(PlayerView, props("a", "library:1")));
  });
  try {
    assert.equal(scope().shown.line2, "Album a");
    assert.equal(scope().shown.notice, undefined);
    await act(() => {
      playback.state = { ...playback.state, status: "idle", error: "boom", errorCode: null };
      for (const listener of playback.listeners) listener();
    });
    assert.equal(typeof scope().shown.notice, "string");
  } finally {
    await act(() => renderer?.unmount());
  }
});
