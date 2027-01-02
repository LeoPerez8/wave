import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance } from "react-test-renderer";

import {
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubImports,
  stubModule,
} from "../perf/renderHarness.ts";
import type { Spine } from "../library/useSpine.ts";
import { goWithRows, type WhenSettled } from "../library/listJump.ts";
import type { SongListEntry } from "./songListSources.ts";

// A tap on a mounted song list as its order changes acts once: Android and JS take the touches
// from the rows at different moments, and a row's press ran with the list's own answer (#3358).
// A jump of its index then left it empty: neither order's rows were to be seen where it went.

/** What waits for the UI thread, and for the next frame. */
const ignored: string[] = [];
const ui: (() => void)[] = [];
const frames: (() => void)[] = [];
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  __ui: ui,
  __ignored: ignored,
  requestAnimationFrame: (run: () => void) => frames.push(run),
});
const urls = [
  "SongList.tsx",
  "useSongRows.tsx",
  "SongRow.tsx",
  "useRowMotion.tsx",
  "useTurnTaps.ts",
];
const scope = globalThis as unknown as { __waveTimingDone?: (finished: boolean) => void };
const none = "() => new Set()";
const react = JSON.stringify(import.meta.resolve("react"));
const [{ SongList }] = await loadWithStubs<[typeof import("./SongList.tsx")]>(
  [import.meta.resolve("./SongList.tsx")],
  {
    ...nativeStubs(),
    ...stubImports(
      urls.map((name) => import.meta.resolve(`./${name}`)),
      /^react$|^@wave\/|^\.\/(?!useRowDirections|stagedRows)|^@\/selection\/|^@\/catalog\/(grid|spineScrub|CheckCell)$|^@\/localisation\/|^@\/components\/textVariants$|^@\/native\/drawnTextSizes$|^@\/motion\/(Motion(Presence|Swap)|OrderRow|useOrderFade|motionDuration)$|^react-native-(reanimated|worklets)$/,
      {
        "react-native": {
          View: '"view"',
          useWindowDimensions: "() => ({ width: 400, height: 800, fontScale: 1 })",
        },
        "react-native-gesture-handler": { GestureDetector: "({ children }) => children" },
        "@/library/SpineHead": { SpineRow: "({ children }) => children" },
        "@/catalog/ListSpine": { ListSpine: '"spine"' },
        "./stagedRows": { useStagedRows: "(data) => data" },
        "./useRowDirections": { useRowDirections: "() => ({})" },
        "@/library/favorites": { useFavoriteIds: none, useFavoriteWithoutFileVideos: none },
        "@/lib/screenSight": {
          useSightedStore: "(_, get) => get()",
          useScreenSight: "() => ({ visible: () => true })",
        },
        "@/playback/hooks": { useCurrentPlayingIds: none },
        "@/playback/PlayHistory": { unavailableStreamedVideos: "{ get: () => new Set() }" },
        "@/native/waveNative": { online: "() => globalThis.__online !== false" },
        "@/lib/ignoredTap": {
          noteIgnoredTap: "(why, on) => void globalThis.__ignored.push(`${on}: ${why}`)",
        },
        "@/settings/ytMusic": { useYtMusicEnabled: "() => true", ytMusicEnabled: "() => true" },
        "@/ytmusic/YtDownloads": { useSongListDownloads: "() => ({ jobs: [] })" },
        "@/theme/useThemeColor": { useThemeColor: "(names) => names" },
        "@/settings/longPressDelay": { useLongPressDelayMs: "() => 400" },
        "@/motion/measureRect": {
          measureRectNow: "() => ({ left: 0, top: 0, right: 400, bottom: 800 })",
        },
        "@/motion/Press": { Press: '"press"' },
        "@/components/Text": { Text: '"text"' },
        "@/catalog/Artwork": { Artwork: '"artwork"' },
      },
    ),
    "react-native-worklets": stubModule(`
      export const scheduleOnUI = run => void globalThis.__ui.push(run);
      export const scheduleOnRN = (run, ...args) => run(...args);
    `),
    "./miniPlayerClearance": stubModule("export const useMiniPlayerClearance = () => ({})"),
    "@legendapp/list/react-native": stubModule(`
      export const LegendList = null;
    `),
    "@legendapp/list/reanimated": stubModule(`
      import { createElement, useImperativeHandle } from ${react};
      const state = {
        scroll: 0, startBuffered: 0, endBuffered: 9,
        positionAtIndex: index => index * 56, sizeAtIndex: () => 56,
      };
      export const AnimatedLegendList = ({ ref, data, renderItem, keyExtractor }) => {
        useImperativeHandle(ref, () => ({ getState: () => state }), []);
        return data.map((item, index) =>
          createElement("cell", { key: keyExtractor(item, index) }, renderItem({ item, index })));
      };
    `),
    "@/lib/legendListRef": stubModule(`
      import { useRef } from ${react};
      export const useLegendListRef = () => useRef(null);
    `),
    ...iconStubs({}),
  },
);

const titleOf = (title: string) => title;
const entry = (title: string) =>
  ({
    source: { kind: "ytMusic", song: { videoId: title, title, artists: ["The Harbor Lights"] } },
    gated: true,
  }) as unknown as SongListEntry;

const listOf = async () => {
  const played: string[] = [];
  /** The rows the list was moved to. */
  const jumps: number[] = [];
  const jumping = {
    current: {
      scrollToIndex: ({ index }: { index: number }) => void jumps.push(index),
      getNativeScrollRef: () => null,
    },
  };
  const spine = {
    show: true,
    onJump: (entry: { index: number }, landed?: () => void, whenSettled?: WhenSettled) =>
      goWithRows(jumping, entry.index, undefined, landed, whenSettled),
  } as unknown as Spine;
  const list = (data: string[], sort: string) =>
    createElement(SongList<string>, {
      data,
      keyExtractor: titleOf,
      song: entry,
      context: { kind: "library" } as never,
      motion: { sort },
      spine,
      onPlay: (title) => void played.push(title),
      onMenu: () => {},
    });
  const songs = ["Anchor", "Breakwater", "Current"];
  let tree!: ReturnType<typeof create>;
  await act(async () => void (tree = create(list(songs, "title"))));
  const cell = (index: number) => tree.root.findAll((node) => String(node.type) === "cell")[index]!;
  const mounted = (node: ReactTestInstance) => {
    try {
      return node.parent !== undefined;
    } catch {
      return false;
    }
  };
  /** What React does with a touch Android aimed at [target]: it reaches it and all around it. */
  const bubble = (target: ReactTestInstance, name: string, y: number, timestamp: number) => {
    const event = {
      nativeEvent: { pageX: 60, pageY: y, timestamp, touches: [{}] },
      currentTarget: {},
    };
    for (let node: ReactTestInstance | null = target; node; node = node.parent)
      if (typeof node.type === "string") node.props[name]?.(event);
  };
  return {
    played,
    jumps,
    jump: (index: number) =>
      act(async () =>
        tree.root.find(({ type }) => String(type) === "spine").props["spine"].onJump({ index }),
      ),
    /** The new order's fade ends. */
    fade: () =>
      act(async () => {
        scope.__waveTimingDone!(true);
        await new Promise((done) => setTimeout(done, 60));
      }),
    sort: () => act(async () => tree.update(list(songs.toReversed(), "artist"))),
    order: () => [0, 1, 2].map((index) => titleIn(cell(index))),
    /** The press of the row at [index], or its cell, where Android aims once rows take no touch. */
    row: (index: number) => cell(index).find((node) => String(node.type) === "press"),
    cell,
    takesTouches: (index: number) =>
      cell(index).findAll((node) => node.props["pointerEvents"] === "none").length === 0,
    down: (target: ReactTestInstance, index: number) =>
      act(async () => bubble(target, "onTouchStart", index * 56 + 28, 0)),
    /** The finger lifts: a pressed row's own press runs first, as React Native has it. */
    up: (target: ReactTestInstance, index: number) =>
      act(async () => {
        assert.ok(mounted(target));
        if (String(target.type) === "press") target.props["onPress"]({});
        bubble(target, "onTouchEnd", index * 56 + 28, 60);
      }),
    /** The UI thread and the frames after it. */
    frames: async (count: number) => {
      for (let at = 0; at < count; at++)
        await act(async () => [frames, ui].forEach((due) => due.splice(0).forEach((run) => run())));
    },
    end: () => act(async () => tree.unmount()),
  };
};
const titleIn = (cell: ReactTestInstance) =>
  ["Anchor", "Breakwater", "Current"].find((title) =>
    cell
      .findAll((node) => String(node.type) === "press")[0]!
      .props["accessibilityLabel"].includes(title),
  );

test("a tap that a row took as the order began to turn plays its song once", async () => {
  const list = await listOf();
  await list.sort();
  assert.equal(list.takesTouches(0), false, "JS has turned; Android had aimed at the row before");
  const row = list.row(0);
  await list.down(row, 0);
  await list.frames(4);
  assert.deepEqual(list.order(), ["Anchor", "Breakwater", "Current"], "it waits for the finger");
  await list.up(row, 0);
  assert.deepEqual(list.played, ["Anchor"]);
  assert.deepEqual(list.order(), ["Current", "Breakwater", "Anchor"]);
  await list.end();
});

test("a tap that no row took as the order turns plays the song in sight once", async () => {
  const list = await listOf();
  await list.sort();
  await list.down(list.cell(0), 0);
  await list.up(list.cell(0), 0);
  await list.frames(4);
  assert.deepEqual(list.order(), ["Current", "Breakwater", "Anchor"]);
  await list.down(list.cell(0), 0);
  await list.up(list.cell(0), 0);
  assert.deepEqual(list.played, ["Anchor", "Anchor"], "the old order is still the one in sight");
  await list.end();
});

test("a tap on a row at rest plays its song once", async () => {
  const list = await listOf();
  await list.down(list.row(1), 1);
  await list.up(list.row(1), 1);
  assert.deepEqual(list.played, ["Breakwater"]);
  assert.deepEqual(ignored, [], "a tap that plays says nothing");
  await list.end();
});

test("a tap on a song that can't stream offline plays nothing and is noted without its name", async () => {
  const list = await listOf();
  Object.assign(globalThis, { __online: false });
  await list.down(list.row(1), 1);
  await list.up(list.row(1), 1);
  Object.assign(globalThis, { __online: true });
  assert.deepEqual(list.played, []);
  assert.deepEqual(ignored.splice(0), ["a song row: offline"]);
  await list.end();
});

test("a jump of the index as the order turns waits for its rows to be seen", async () => {
  const list = await listOf();
  await list.jump(0);
  assert.deepEqual(list.jumps, [0], "at rest it goes at once");
  await list.sort();
  await list.jump(1);
  await list.frames(3);
  assert.deepEqual(list.order(), ["Current", "Breakwater", "Anchor"]);
  await list.jump(2);
  await list.frames(4);
  assert.deepEqual(list.jumps, [0], "the old rows stay behind, and the new ones are unseen");
  await list.fade();
  assert.deepEqual(list.jumps, [0, 2], "once, to the last place asked for");
  await list.end();
});
