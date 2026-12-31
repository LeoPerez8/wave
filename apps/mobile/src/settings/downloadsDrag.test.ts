import assert from "node:assert/strict";
import { test } from "node:test";
import type { DownloadingList, DownloadListRow } from "@wave/core";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { NativeYtSong } from "@/native/waveYtMusic";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const moved: string[][] = [];
const scope = globalThis as unknown as {
  __moved: string[][];
  __waveTimingDone?: (finished: boolean) => void;
};
scope.__moved = moved;

const [{ useDownloadsDrag, useDragGrip }] = await loadWithStubs<
  [typeof import("./downloadsDrag.ts")]
>([import.meta.resolve("./downloadsDrag.ts")], {
  ...nativeStubs(),
  "react-native-reanimated": stubModule(`
    export * from "${countingReanimated}";
    export { default } from "${countingReanimated}";
    export const useAnimatedReaction = () => {}, scrollTo = () => {};
    export const useFrameCallback = () => ({ setActive() {} });
  `),
  "react-native-gesture-handler": stubModule(
    "export const usePanGesture = config => config, GestureDetector = null;",
  ),
  "react-native-worklets": stubModule(
    "export const scheduleOnRN = (run, ...args) => run(...args), scheduleOnUI = scheduleOnRN;",
  ),
  "@/lib/useListScroll": stubModule(
    "const scroll = { get: () => 0, set() {} }; export const useListScroll = () => ({ scrollRef: {}, scroll });",
  ),
  "@/ytmusic/YtDownloads": stubModule(
    "export const moveQueuedDownloads = order => globalThis.__moved.push(order);",
  ),
});

const ROW = 80;
const ids = ["a", "b", "c"];
const rows = ids.map((id, index) => ({
  kind: "waiting",
  key: id,
  groupKey: "g",
  index,
  count: ids.length,
  queued: { id },
})) as unknown as DownloadListRow<NativeYtSong>[];
const list = {
  groups: [{ key: "g", queued: ids.map((id) => ({ id })), started: 0 }],
  downloading: [],
} as unknown as DownloadingList<NativeYtSong>;
/** What the list was asked about its cells' transitions, by when: a time in ms, or none to hold. */
const held: { ms: number | undefined; moved: number }[] = [];
const listRef = {
  current: {
    holdItemTransitions: (ms?: number) => void held.push({ ms, moved: moved.length }),
    getState: () => ({
      sizes: new Map(ids.map((id) => [id, ROW])),
      getAverageItemSizes: () => ({}),
      contentLength: 240,
    }),
  },
} as never;
const view = (top: number) => ({
  measureInWindow: (answer: (x: number, y: number, width: number, height: number) => void) =>
    answer(0, top, 300, ROW),
});

type Grip = {
  onActivate: () => void;
  onUpdate: (event: { translationY: number }) => void;
  onDeactivate: (event: { canceled: boolean }) => void;
};

const opened = async () => {
  let drag!: ReturnType<typeof useDownloadsDrag>;
  const grips: Grip[] = [];
  const Page = () => {
    drag = useDownloadsDrag({ list, rows, listRef });
    drag.container.current = view(0) as never;
    ids.forEach((id, index) => {
      // oxlint-disable-next-line react-hooks/rules-of-hooks -- The same three rows every render.
      grips[index] = useDragGrip(
        drag.rowDrag,
        { kind: "song", key: id, groupKey: "g" },
        { current: view(index * ROW) },
      ) as unknown as Grip;
    });
    return null;
  };
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(Page));
  });
  return { drag: () => drag, grips, close: () => act(() => tree.unmount()) };
};

test("a dropped download glides to its place before the order changes, and nothing else lifts meanwhile", async () => {
  const page = await opened();
  try {
    await act(async () => {
      page.grips[0]!.onActivate();
    });
    assert.equal(page.drag().drag?.key, "a");
    await act(() => page.grips[0]!.onUpdate({ translationY: 95 }));
    resetTimedAnimations();
    await act(() => page.grips[0]!.onDeactivate({ canceled: false }));
    assert.equal(timedAnimations(), 1);
    assert.equal(page.drag().rowDrag.travel.get(), ROW, "the copy rests on the place it lands");
    assert.deepEqual(moved, []);
    await act(async () => {
      page.grips[2]!.onActivate();
    });
    assert.equal(page.drag().drag?.key, "a");
    held.length = 0;
    await act(async () => scope.__waveTimingDone!(true));
    assert.equal(page.drag().drag, null);
    assert.deepEqual(moved, [["b", "a", "c"]]);
    assert.deepEqual(held[0], { ms: undefined, moved: 0 }, "cells don't slide to the new order");
  } finally {
    await page.close();
    moved.length = 0;
  }
});

test("a drag Android takes away glides back and moves nothing", async () => {
  const page = await opened();
  try {
    await act(async () => {
      page.grips[0]!.onActivate();
    });
    await act(() => page.grips[0]!.onUpdate({ translationY: 95 }));
    await act(() => page.grips[0]!.onDeactivate({ canceled: true }));
    assert.equal(page.drag().rowDrag.travel.get(), 0);
    await act(() => scope.__waveTimingDone!(true));
    assert.equal(page.drag().drag, null);
    assert.deepEqual(moved, []);
  } finally {
    await page.close();
  }
});
