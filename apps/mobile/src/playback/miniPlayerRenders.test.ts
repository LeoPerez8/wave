import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { PlaybackState } from "./playbackStores.ts";
import {
  resetTimedAnimations,
  timedAnimations,
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

// What a song change renders in the mini player (#1533): only the playing song's part (its
// cover, title, artist and play button); the pill's glass, its gestures and its frame stay.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));

/** What the stubs count and hold, by name; and the playback store the mini player reads. */
interface Scope {
  enabled: boolean;
  thumb: string | null;
  /** The song Wave was left on, while its queue comes back. */
  awaited: object | null;
  renders: Record<string, number>;
  /** What the cover, the button and the lines last showed. */
  shown: Record<string, unknown>;
  /** The swipe up's gesture, the number its start gets, and what it did to the sheet. */
  swipeUp?: Record<"onBegin" | "onActivate" | "onUpdate" | "onDeactivate", (event: object) => void>;
  dragStart: number | null;
  sheet: string[];
  /** The last rectangle handed to the motion as the pill's place. */
  placed?: object | null;
  playback: { state: PlaybackState; listeners: Set<() => void> };
}
const SCOPE_KEY = "__waveMiniPlayerRenders";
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
    enabled: true,
    thumb: null,
    awaited: null,
    renders: {},
    shown: {},
    dragStart: 1,
    sheet: [],
    playback: { state: idle, listeners: new Set() },
  });
};
scope();
const shared = `globalThis.${SCOPE_KEY}`;
const count = (name: string) =>
  `(${shared}.renders[${name}] = (${shared}.renders[${name}] ?? 0) + 1)`;

const [{ MiniPlayer }, { swipeCarriesFor }] = await loadWithStubs<
  [typeof import("./MiniPlayer.tsx"), typeof import("./miniPlayerSwipe.ts")]
>([import.meta.resolve("./MiniPlayer.tsx"), import.meta.resolve("./miniPlayerSwipe.ts")], {
  ...nativeStubs(),
  "expo-router": stubModule("export const useIsFocused = () => true"),
  "@/chrome/playerRoom": stubModule("export const PlayerRoomRelease = () => null;"),
  "react-native-reanimated": stubModule(`
      export * from "${countingReanimated}";
      export { default } from "${countingReanimated}";
      export const LayoutAnimationConfig = ({children}) => children;
      export const useReducedMotion = () => Boolean(globalThis.waveReduced);
    `),
  "react-native-gesture-handler": stubModule(`
      export const GestureDetector = ({ children }) => children;
      export const usePanGesture = (config) => {
        ${count(`"usePanGesture"`)};
        if (config.activeOffsetY) ${shared}.swipeUp = config;
        return {};
      };
    `),
  "react-native-worklets": stubModule(
    `export const scheduleOnRN = (work, ...args) => work(...args);`,
  ),
  ...iconStubs({
    IconPlayerPauseFilled: "pause",
    IconPlayerPlayFilled: "play",
    IconPlayerTrackNextFilled: "next",
  }),
  "@/lib/renderCost": stubModule(`
      export const useRenderCost = () => {};
      export const useOwnRenderCost = () => null;
    `),
  "@/perf/perf": stubModule(`export const useRenderCount = (name) => { ${count("name")}; };`),
  "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${core};
      const localisation = { language: "en", strings: catalogueOf("en") };
      export const useLocalisation = () => localisation;
    `),
  "@/catalog/Artwork": stubModule(`
      export const Artwork = ({ uri }) => { ${count(`"Artwork"`)}; ${shared}.shown.artwork = uri; return null; };
    `),
  "@/catalog/grid": stubModule(
    `export const CELL = 8; export const grid = { margin: 16, row: 56 };`,
  ),
  "@/chrome/chrome": stubModule(`
      export const useMiniPlayerHeight = () => 56;
      export const useTabBarTop = () => 80;
      export const useOverTabBar = () => true;
    `),
  "@/chrome/onFloatingChrome": stubModule(
    `export const OnFloatingChrome = ({ children }) => children;`,
  ),
  "@/components/IconButton": stubModule(`
      export const IconButton = ({ icon, label, onLongPress }) => {
        ${count("`IconButton(${icon})`")};
        ${shared}.shown[icon] = label;
        ${shared}.shown[\`\${icon}:hold\`] = onLongPress;
        return null;
      };
    `),
  "@/glass/Glass": stubModule(`export const Glass = () => { ${count(`"Glass"`)}; return null; };`),
  "@/glass/waveGlass": stubModule(`export const NativeWaveGhost = () => null;`),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#ffffff";`),
  "@/motion/bounce": stubModule(`
      const spring = { damping: 20 };
      export const useBounceSpring = () => spring;
    `),
  "@/motion/Press": stubModule(`
      import { createElement } from ${react};
      export const Press = ({ children, accessibilityLabel, onLongPress }) => {
        ${count(`"Press"`)};
        ${shared}.shown.label = accessibilityLabel;
        ${shared}.shown["song:hold"] = onLongPress;
        return createElement("pressable", null, children);
      };
    `),
  "@/motion/heldTouch": stubModule(`
      const owner = { held: false, revision: 0 };
      export const menuTouchOwnership = { get: () => owner, allows: () => true };
      export const observeMenuTouchOwnership = () => () => {};
    `),
  "@/nowPlaying/uiTap": stubModule(`export const useUiTap = () => ({}), UI_TAP_FACE = {};`),
  "@/nowPlaying/playerMorph": stubModule(`
      export const measureMiniPart = () => {};
      export const placeMiniPlayer = (_of, rect) => { ${shared}.placed = rect; };
      export const miniContentsOpacity = () => 1, sheetTravel = (dy) => dy;
    `),
  "@/nowPlaying/sheet": stubModule(`
      export const useNowPlayingShown = () => false;
      export const beginNowPlayingDrag = () => { ${shared}.sheet.push("follow"); }, endNowPlayingDrag = () => {};
      export const beginNowPlayingDragOnUi = () => ${shared}.dragStart;
      export const endNowPlayingDragOnUi = () => { ${shared}.sheet.push("release"); };
      export const pressFollowsUiTap = () => false, tapOpenNowPlayingOnUi = () => {};
      export const sheetHeight = { get: () => 800 }, sheetOffset = {
        get: () => 800, set: () => { ${shared}.sheet.push("move"); },
      };
    `),
  "./PlayPauseGlyph": stubModule(`export const PlayPauseGlyph = () => null;`),
  "./actions": stubModule(`
      export const skipToNext = async () => {}, skipToPrevious = async () => {};
      export const togglePlayPause = () => {};
    `),
  "./openingSong": stubModule(`
      import { useSyncExternalStore } from ${react};
      const { playback } = ${shared};
      const follow = (listener) => { playback.listeners.add(listener); return () => playback.listeners.delete(listener); };
      const awaited = () => (playback.state.item === null ? ${shared}.awaited : null);
      export const useAwaitedSong = () => useSyncExternalStore(follow, awaited);
      export const useOpeningSong = () => useSyncExternalStore(follow, () =>
        playback.state.item !== null ? "loaded" : awaited() !== null ? "awaited" : "none");
    `),
  "@/settings/ytMusic": stubModule(`export const useYtMusicEnabled = () => ${shared}.enabled;`),
  "@/playback/Queue": stubModule(`
      const queue = { entries: [{ key: "c", trackId: "yt:video" }], index: 0 };
      export const queueState = { get: () => queue, subscribe: () => () => {} };
    `),
  "@/playback/queueTracks": stubModule(`
      const state = ${shared};
      export const queueTracks = {
        get: () => new Map([["yt:video", { thumbPath: state.thumb, ytSong: {videoId: "video", artworkUrl: "https://lh3.googleusercontent.com/row"} }]]),
        subscribe: (listener) => { state.playback.listeners.add(listener); return () => state.playback.listeners.delete(listener); },
      };
    `),
  "./Player": stubModule(`
      const { playback } = ${shared};
      export const playbackState = {
        get: () => playback.state,
        subscribe: (listener) => { playback.listeners.add(listener); return () => playback.listeners.delete(listener); },
      };
    `),
  "./networkSignal": stubModule(`
      import { useSyncExternalStore } from ${react};
      const { playback } = ${shared};
      export const useNetworkSignal = () => ({signal:useSyncExternalStore(
        listener => { playback.listeners.add(listener); return () => playback.listeners.delete(listener); },
        () => playback.state.waitingForConnection ? "offline" : "playing"
      )});
    `),
  "./holdPlayingActions": stubModule(
    `export const holdPlayingActions = () => {}; ${shared}.shown.holdPlayingActions = holdPlayingActions;`,
  ),
});

const song = (id: string): NonNullable<PlaybackState["item"]> => ({
  id,
  title: `Song ${id}`,
  artist: `Artist ${id}`,
  album: null,
  artworkUri: `file:///covers/${id}.jpg`,
});

const report = async (next: Partial<PlaybackState>) => {
  const { playback } = scope();
  await act(() => {
    playback.state = { ...playback.state, ...next };
    for (const listener of playback.listeners) listener();
  });
};

const onOpen = () => {};

const mount = async (): Promise<ReactTestRenderer> => {
  scope().playback.state = {
    ...idle,
    status: "ready",
    isPlaying: true,
    playWhenReady: true,
    item: song("a"),
  };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(MiniPlayer, { backdropId: "tabs", onOpen }));
  });
  scope().renders = {};
  return renderer!;
};

test("a song change renders only the song's part: cover, lines and play button (#1533)", async () => {
  const renderer = await mount();
  try {
    await report({ item: song("b") });
    const { renders, shown } = scope();
    assert.equal(renders.MiniPlayer, undefined, "the pill's frame and gestures don't render");
    assert.equal(renders.usePanGesture, undefined, "its gestures aren't set up again");
    assert.equal(renders.Glass, undefined, "its glass doesn't render");
    assert.equal(renders.MiniPlayerSong, 1);
    assert.equal(renders.Artwork, 1);
    assert.equal(renders["IconButton(next)"], undefined, "Next stays as it was");
    assert.equal(shown.artwork, "file:///covers/b.jpg");
    assert.equal(shown.pause, "Pause Song b");
    assert.match(String(shown.label), /Song b/);
    assert.match(String(shown.label), /Artist b/);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("play and pause render only the song's part", async () => {
  const renderer = await mount();
  try {
    await report({ playWhenReady: false, isPlaying: false });
    const { renders, shown } = scope();
    assert.equal(renders.MiniPlayer, undefined);
    assert.equal(renders.MiniPlayerSong, 1);
    assert.equal(shown.play, "Play Song a");
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a report that changes nothing shown renders nothing", async () => {
  const renderer = await mount();
  try {
    // The player buffers and resumes: the same song, playing, with no notice to show.
    await report({ status: "buffering", isPlaying: false });
    await report({ status: "ready", isPlaying: true });
    assert.deepEqual(scope().renders, {});
  } finally {
    await act(() => renderer.unmount());
  }
});

test("the mini player shows nothing until something plays, and leaves when it stops", async () => {
  scope().playback.state = idle;
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(MiniPlayer, { backdropId: "tabs", onOpen }));
  });
  try {
    assert.equal(renderer!.toJSON(), null);
    resetTimedAnimations();
    await report({ status: "ready", item: song("a"), playWhenReady: true });
    assert.equal(timedAnimations(), 1);
    await report({ item: song("b") });
    await report({ item: song("a") });
    assert.equal(timedAnimations(), 9, "both lines trade places twice; the pill stays");
    assert.notEqual(renderer!.toJSON(), null);
    assert.equal(scope().shown.artwork, "file:///covers/a.jpg");
    await report({ status: "idle", item: null, playWhenReady: false });
    const sinking = () => renderer!.root.findAllByProps({ pointerEvents: "none" });
    assert.ok(sinking().length > 0, "it sinks away, untouchable");
    assert.match(String(scope().shown.label), /Song a/, "with the song it had");
    const sunk = (globalThis as unknown as { __waveTimingDone: (finished: boolean) => void })
      .__waveTimingDone;
    // A song that loads meanwhile raises it again; the interrupted sinking takes nothing away.
    await report({ item: song("b") });
    await act(() => sunk(false));
    assert.match(String(scope().shown.label), /Song b/);
    await report({ item: null });
    await act(() =>
      (globalThis as unknown as { __waveTimingDone: (finished: boolean) => void }).__waveTimingDone(
        true,
      ),
    );
    assert.equal(renderer!.toJSON(), null);
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("the song Wave was left on fills the pill untouchable, and its own loading changes nothing", async () => {
  const state = scope();
  state.playback.state = idle;
  const { id, title, artist } = song("a");
  state.awaited = { id, title, artist, cover: "file:///covers/a.jpg" };
  let renderer!: ReactTestRenderer;
  await act(() => {
    renderer = create(createElement(MiniPlayer, { backdropId: "tabs", onOpen }));
  });
  try {
    const drawn = () => [state.shown.artwork, state.shown.label, state.shown.play];
    const before = drawn();
    assert.equal(before[0], "file:///covers/a.jpg");
    assert.match(String(before[1]), /Song a.*Artist a/);
    assert.equal(before[2], "Play Song a");
    const button = renderer.root.findByType("pressable" as never);
    const untouchable = () =>
      renderer.root.findAllByProps({
        pointerEvents: "none",
        importantForAccessibility: "no-hide-descendants",
      }).length;
    assert.ok(untouchable() > 0);
    resetTimedAnimations();
    await report({ status: "ready", item: song("a") });
    assert.deepEqual(drawn(), before);
    assert.equal(renderer.root.findByType("pressable" as never), button);
    assert.equal(timedAnimations(), 0);
    assert.equal(untouchable(), 0, "it takes touches once loaded");
  } finally {
    state.awaited = null;
    await act(() => renderer.unmount());
  }
});

test("holding Play, Pause or the song opens the playing song's menu with the long-press haptic (#1627)", async () => {
  const renderer = await mount();
  try {
    const { shown } = scope();
    assert.equal(typeof shown.holdPlayingActions, "function");
    assert.equal(shown["pause:hold"], shown.holdPlayingActions);
    await report({ playWhenReady: false, isPlaying: false });
    assert.equal(scope().shown["play:hold"], shown.holdPlayingActions);
    assert.equal(shown["next:hold"], undefined, "holding Next does nothing");
    assert.equal(shown["song:hold"], shown.holdPlayingActions, "holding the song: the same hold");
  } finally {
    await act(() => renderer.unmount());
  }
});

test("the mini player restores the artist after a failure without replacing the tap target", async () => {
  const renderer = await mount();
  try {
    const button = renderer.root.findByType("pressable" as never);
    await report({ error: "error" });
    assert.doesNotMatch(String(scope().shown.label), /Artist a/);
    await report({ error: null });
    assert.equal(button, renderer.root.findByType("pressable" as never));
    assert.match(String(scope().shown.label), /Artist a/);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("remove animations reveals the first song immediately", async () => {
  scope().playback.state = idle;
  Object.assign(globalThis, { waveReduced: true });
  let renderer!: ReactTestRenderer;
  try {
    await act(() => {
      renderer = create(createElement(MiniPlayer, { backdropId: "tabs", onOpen }));
    });
    resetTimedAnimations();
    await report({ item: song("a") });
    assert.equal(timedAnimations(), 0);
    assert.match(String(scope().shown.label), /Artist a/);
    await report({ item: song("b") });
    await report({ item: null });
    assert.equal(timedAnimations(), 0);
    assert.equal(renderer.toJSON(), null);
  } finally {
    Object.assign(globalThis, { waveReduced: false });
    await act(() => renderer.unmount());
  }
});

test("a network wait and an interrupted reconnect only ease the thumbnail, keeping the artist", async () => {
  resetTimedAnimations();
  const renderer = await mount();
  try {
    assert.equal(timedAnimations(), 0);
    const button = renderer.root.findByType("pressable" as never);
    for (const waitingForConnection of [true, false, true, false]) {
      await report({ waitingForConnection });
      assert.match(String(scope().shown.label), /Artist a/);
      assert.equal(renderer.root.findByType("pressable" as never), button);
    }
    await report({ waitingForConnection: false });
    assert.equal(timedAnimations(), 4);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a stream uses its own row cover until its cached thumbnail arrives", async () => {
  const renderer = await mount();
  const state = scope();
  try {
    await report({ item: { ...song("c"), artworkUri: null } });
    assert.equal(state.shown.artwork, "https://lh3.googleusercontent.com/row");
    state.renders = {};
    await report({});
    assert.deepEqual(state.renders, {});
    state.enabled = false;
    await report({ item: { ...song("c"), artworkUri: null } });
    assert.equal(state.shown.artwork, undefined);
    state.thumb = "file:///cached.jpg";
    await report({});
    assert.equal(state.shown.artwork, "file:///cached.jpg");
    await report({ item: { ...song("d"), artworkUri: null } });
    assert.equal(state.shown.artwork, undefined);
  } finally {
    state.enabled = true;
    state.thumb = null;
    await act(() => renderer.unmount());
  }
});

test("a swipe up the opening player refuses moves nothing; one it takes moves the sheet (#3282)", async () => {
  const renderer = await mount();
  const swipe = (start: number | null): string[] => {
    Object.assign(scope(), { dragStart: start, sheet: [] });
    const event = { translationY: -40, velocityY: -100, canceled: false };
    for (const at of ["onBegin", "onActivate", "onUpdate", "onDeactivate"] as const)
      scope().swipeUp?.[at](event);
    return scope().sheet;
  };
  try {
    assert.deepEqual(swipe(null), []);
    assert.deepEqual(swipe(3), ["follow", "move", "release"]);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("the pill's place is its own in the window, though its gesture reports it at 0, 0 (#3296)", async () => {
  const renderer = await mount();
  try {
    const pill = renderer.root.find(
      (node) => typeof node.type === "string" && node.props.pointerEvents === "box-none",
    );
    await act(() =>
      (pill.props as { onLayout: (event: object) => void }).onLayout({
        nativeEvent: { layout: { x: 0, y: 0, width: 328, height: 56 } },
      }),
    );
    // Its margin, and the 800 dp window less the 80 dp under the pill and the 56 of its height.
    assert.deepEqual(scope().placed, { x: 16, y: 664, width: 328, height: 56 });
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a song that changes by itself fades its lines; one a swipe carries is there at once (#3310)", async () => {
  const renderer = await mount();
  const leaving = () =>
    renderer.root.findAll(
      (node) =>
        typeof node.type === "string" &&
        node.props.importantForAccessibility === "no-hide-descendants",
    ).length;
  try {
    await report({ item: song("b") });
    assert.equal(leaving(), 2, "the old title and artist fade out");
    swipeCarriesFor(60_000);
    await report({ item: song("c") });
    assert.equal(leaving(), 0);
    swipeCarriesFor(0);
    await report({ item: song("d") });
    assert.equal(leaving(), 2, "the next change by itself fades again");
  } finally {
    swipeCarriesFor(0);
    await act(() => renderer.unmount());
  }
});
