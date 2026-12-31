import assert from "node:assert/strict";
import { test } from "node:test";
import * as Effect from "effect/Effect";
import { catalogueOf } from "@wave/core";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { motionStubs, resize } from "./settingsMotionHarness.ts";
import {
  loadWithStubs,
  stubModule,
  stubImports,
  resetTimedAnimations,
  timedAnimations,
} from "../perf/renderHarness.ts";
import { publishLibraryChange, publishScanFinished } from "../library/libraryChanges.ts";

const device = {
  strings: catalogueOf("en"),
  focus: () => () => {},
  state: (_state: string) => {},
  sheet: null as null | { label: string; render: () => ReactElement },
  local: (): Effect.Effect<{ count: number; bytes: number }> =>
    Effect.succeed({ count: device.count, bytes: device.count * 4e6 }),
  reads: 0,
  roots: [{ path: "/storage/emulated/0/Music" }] as { path: string }[] | null,
  unrolled: undefined as readonly { part: string }[] | null | undefined,
  count: 0,
  free: 48,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __storage: device });

const pageModules = [
  import.meta.resolve("./SettingsPage.tsx"),
  import.meta.resolve("../components/SettingsRow.tsx"),
];
const [{ StorageRow }] = await loadWithStubs<[typeof import("./StorageRow.tsx")]>(
  [import.meta.resolve("./StorageRow.tsx")],
  {
    ...stubImports(pageModules, /^(?:react|@wave\/core|@\/components\/SettingsRow|\.\/Text)$/, {
      "@/motion/Press": { Press: '"button"' },
      "@/motion/MotionSwap": { MotionSwap: "({ children }) => children" },
      "@/motion/flightPlace": { leavesFrom: "(_place, _away, part) => part" },
      "@/catalog/grid": { CELL: "8", grid: "{row:56}" },
      "./SettingsGlyph": { SETTINGS_GLYPH_GAP: "8" },
    }),
    "./Text": stubModule('export const Text = "lineText";'),
    ...motionStubs,
    "react-native": stubModule(
      `export const View="view", AppState={addEventListener:(_, fn)=>{globalThis.__storage.state=fn;return {remove(){}}}};`,
    ),
    "expo-router": stubModule(`export const useFocusEffect=fn=>{globalThis.__storage.focus=fn};`),

    "@/catalog/Hairline": stubModule(`export const Hairline="line";`),
    "@/components/Text": stubModule(`export const Text="text";`),
    "@/overlay/CardHeading": stubModule(`export const CardHeading="heading";`),
    "@/library/hooks": stubModule(
      `export const useLoadedScanRoots=()=>globalThis.__storage.roots;`,
    ),
    "@/settings/StorageBar": stubModule(`
      export const StorageRing="ring", StorageBar="bar", LitBy="lit";
      export const unrollStorage=slices=>{globalThis.__storage.unrolled=slices};
    `),
    "@/overlay/overlay": stubModule(
      `export const openOverlay=sheet=>{globalThis.__storage.sheet=sheet};`,
    ),
    "@/localisation/localisation": stubModule(
      `export const useLocalisation=()=>({language:"en",strings:globalThis.__storage.strings});`,
    ),
    "@/library/libraryChanges": import.meta.resolve("../library/libraryChanges.ts"),
    "@/settings/storageReadings": import.meta.resolve("./storageReadings.ts"),
    "@/library/runtime": stubModule(`
      import * as Effect from "${import.meta.resolve("effect/Effect")}";
      export const appRuntime = Effect;
    `),
    "@/library/LibraryStore": stubModule(`
      import * as Effect from "${import.meta.resolve("effect/Effect")}";
      export const LibraryStore = Effect.succeed({
        get localStorageUsage() { return globalThis.__storage.local(); }
      });
    `),
    "@/native/waveNative": stubModule(`
      const device = globalThis.__storage;
      export const WaveNative = { phoneStorage: async()=>{
        device.reads++;
        return {app:120e6,dataIncludingCache:200e6,cache:50e6,free:device.free*1e9,capacity:256e9};
      }};
    `),
  },
);

test("the row and open sheet follow focus, file changes, scan completion and resume together", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const flush = async () => {
    await act(async () => {
      t.mock.timers.tick(1000);
    });
  };
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(StorageRow));
  });
  const row = () => ({
    onPress: tree.root.findByType("button" as never).props.onPress,
    summary: tree.root.findAllByType("lineText" as never)[1]!.props.children,
  });
  const original = tree.root.findAllByType("lineText" as never)[1]!;
  const blur = device.focus();
  assert.equal(device.reads, 0);
  const button = tree.root.findByType("button" as never);
  resetTimedAnimations();
  resize(tree.root, 56);
  await flush();
  resize(tree.root, 82);
  assert.equal(timedAnimations(), 1);
  assert.ok(original !== tree.root.findAllByType("lineText" as never)[1]);
  assert.ok(button === tree.root.findByType("button" as never));
  assert.equal(row().summary, "Wave 320 MB · Songs 0 MB · Free 48 GB");
  row().onPress();
  assert.equal(device.sheet?.label, "Storage");
  let sheet!: ReactTestRenderer;
  act(() => {
    sheet = create(device.sheet!.render());
  });
  const labels = () => sheet.root.findAllByType("text" as never).map((node) => node.props.children);
  assert.deepEqual(labels(), [
    "Storage",
    "Wave",
    "320 MB",
    "App",
    "120 MB",
    "Data",
    "150 MB",
    "Cache",
    "50 MB",
    "No local songs",
    "0 MB",
    "Everything else",
    "207.7 GB",
    "Free",
    "48 GB",
    "Capacity",
    "256 GB",
  ]);
  device.count = 1;
  publishLibraryChange({ kind: "tracks", burst: true });
  publishLibraryChange({ kind: "tracks", burst: true });
  await flush();
  assert.equal(device.reads, 2);
  assert.ok(labels().includes("1 local song"));
  assert.match(row().summary, /4 MB/);
  device.count = 0;
  publishLibraryChange({ kind: "tracks" });
  await flush();
  assert.ok(labels().includes("No local songs"));
  device.free = 30;
  publishScanFinished();
  await flush();
  assert.ok(labels().includes("30 GB"));
  publishLibraryChange({ kind: "tracks" });
  device.state("background");
  publishLibraryChange({ kind: "tracks" });
  await flush();
  assert.equal(device.reads, 4);
  device.free = 22;
  device.state("active");
  await flush();
  assert.ok(labels().includes("22 GB"));
  // A cancelled scan announces saved batches but never publishes scan completion.
  device.count = 2;
  publishLibraryChange({ kind: "tracks", scanned: true, burst: true, ids: [1] });
  publishLibraryChange({ kind: "tracks", scanned: true, burst: true, ids: [2] });
  await flush();
  assert.match(row().summary, /8 MB/);
  assert.ok(labels().includes("2 local songs"));
  assert.equal(device.reads, 6);
  blur();
  device.free = 20;
  publishScanFinished();
  await flush();
  assert.equal(device.reads, 6);
  const leave = device.focus();
  await flush();
  assert.match(row().summary, /20 GB/);
  leave();
  act(() => {
    sheet.unmount();
    tree.unmount();
  });
});

test("only the visible row's latest file read runs, while phone storage updates independently", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const flush = () => act(async () => t.mock.timers.tick(1000));
  const readers: AbortSignal[] = [];
  device.free = 35;
  device.local = () =>
    Effect.promise((signal) => {
      readers.push(signal);
      return new Promise<never>(() => {});
    });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(StorageRow));
  });
  const summary = () => tree.root.findAllByType("lineText" as never)[1]!.props.children;
  const blur = device.focus();
  await flush();
  assert.match(summary(), /35 GB/);
  publishScanFinished();
  await flush();
  assert.deepEqual(
    readers.map((signal) => signal.aborted),
    [true, false],
  );
  device.state("background");
  await flush();
  assert.equal(readers[1]!.aborted, true);
  device.state("active");
  await flush();
  assert.equal(readers[2]!.aborted, false);
  blur();
  await flush();
  assert.equal(readers[2]!.aborted, true);
  device.local = () => Effect.succeed({ count: 3, bytes: 12e6 });
  const leave = device.focus();
  await flush();
  assert.match(summary(), /12 MB/);
  leave();
  act(() => tree.unmount());
});

test("the ring stays quiet until every number is read, then unrolls as the row is tapped", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const flush = () => act(async () => t.mock.timers.tick(1000));
  device.local = () => Effect.succeed({ count: 3, bytes: 12e9 });
  device.roots = null;
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(StorageRow));
  });
  const ring = () => tree.root.findByType("ring" as never).props.slices;
  const tap = () => tree.root.findByType("button" as never).props.onPress();
  const parts = () => device.unrolled?.map(({ part }) => part);
  assert.equal(ring(), null);
  tap();
  assert.equal(device.unrolled, null);
  const leave = device.focus();
  await flush();
  assert.equal(ring(), null);
  device.roots = [{ path: "/storage/emulated/0/Music" }];
  act(() => tree.update(createElement(StorageRow)));
  tap();
  assert.deepEqual(parts(), ["wave", "songs", "other", "free"]);
  assert.equal(ring(), device.unrolled);
  device.roots = [{ path: "/storage/1A2B-3C4D/Music" }];
  act(() => tree.update(createElement(StorageRow)));
  tap();
  assert.deepEqual(parts(), ["wave", "other", "free"]);
  leave();
  act(() => tree.unmount());
});

test("a finger on the bar names its slice, and each slice has its row", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(StorageRow));
  });
  device.roots = [{ path: "/storage/emulated/0/Music" }];
  const leave = device.focus();
  await act(async () => t.mock.timers.tick(1000));
  act(() => tree.root.findByType("button" as never).props.onPress());
  let sheet!: ReactTestRenderer;
  act(() => {
    sheet = create(device.sheet!.render());
  });
  const texts = () => sheet.root.findAllByType("text" as never).map((node) => node.props.children);
  assert.deepEqual(
    sheet.root.findAllByType("lit" as never).map(({ props }) => props.slice),
    [0, 1, 2, 3, -1],
  );
  const bar = sheet.root.findByType("bar" as never);
  act(() => bar.props.onPick(1));
  assert.ok(texts().includes("Songs · 5%"));
  act(() => bar.props.onPick(null));
  assert.ok(!texts().includes("Songs · 5%"));
  leave();
  act(() => {
    sheet.unmount();
    tree.unmount();
  });
});
