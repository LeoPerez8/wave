import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { smartPlayContext, type QueueContext } from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import type { ListedSong } from "./mixedSongs.ts";

const phone = {
  online: true,
  selecting: false,
  heard: new Set<() => void>(),
  blur: () => {},
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, wavePhone: phone });

const [{ usePlayableFirst }] = await loadWithStubs<[typeof import("./usePlayableFirst.ts")]>(
  [import.meta.resolve("./usePlayableFirst.ts")],
  {
    "@/motion/scrollHold": import.meta.resolve("../motion/scrollHold.ts"),
    "@/native/waveNative": stubModule(`
      const phone = globalThis.wavePhone;
      export const online = () => phone.online;
      export const subscribeConnectivity = (heard) => {
        phone.heard.add(heard);
        return () => phone.heard.delete(heard);
      };
    `),
    "expo-router": stubModule(`
      import { useEffect } from ${JSON.stringify(import.meta.resolve("react"))};
      export const useFocusEffect = (focus) => useEffect(() => {
        const blur = focus();
        globalThis.wavePhone.blur = blur;
        return blur;
      }, [focus]);
    `),
    "@/selection/selection": stubModule(
      "export const useIsSelecting = () => globalThis.wavePhone.selecting;",
    ),
  },
);

const here = (id: number) => ({ source: "library", track: { id, path: `/${id}` } });
const away = (id: number) => ({ source: "stream", song: { videoId: id } });
const chart = [away(1), here(2), away(3), here(4)] as unknown as readonly ListedSong[];
const placesOf = (songs: readonly ListedSong[]) => songs.map((song) => chart.indexOf(song) + 1);
const itself = (song: ListedSong) => song;

const open = (t: TestContext, context: QueueContext = smartPlayContext("global-top")) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const Page = () => createElement("page", { order: usePlayableFirst(chart, itself, context) });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(Page));
  });
  const order = () =>
    tree.root.findByType("page" as never).props.order as ReturnType<
      typeof usePlayableFirst<ListedSong>
    >;
  t.after(() => {
    act(() => tree.unmount());
    assert.equal(phone.heard.size, 0);
    Object.assign(phone, { online: true, selecting: false });
  });
  return {
    shown: () => placesOf(order().rows),
    shuffled: () => placesOf(order().shuffled),
    sort: () => order().listProps.motion.sort,
    list: () => order().listProps,
    connect: (online: boolean) =>
      act(() => {
        phone.online = online;
        for (const heard of phone.heard) heard();
      }),
    select: (selecting: boolean) =>
      act(() => {
        phone.selecting = selecting;
        tree.update(createElement(Page));
      }),
    pass: (ms: number) => act(() => t.mock.timers.tick(ms)),
  };
};

test("a drop that lasts gathers what plays at the top, and the connection's return undoes it", (t) => {
  const page = open(t);
  const own = page.sort();
  page.connect(false);
  page.pass(3000);
  assert.deepEqual(page.shown(), [1, 2, 3, 4]);
  page.pass(1000);
  assert.deepEqual(page.shown(), [2, 4, 1, 3]);
  assert.deepEqual(page.shuffled(), [2, 4]);
  assert.notEqual(page.sort(), own);
  page.connect(true);
  assert.deepEqual(page.shown(), [2, 4, 1, 3]);
  page.pass(4000);
  assert.deepEqual(page.shown(), [1, 2, 3, 4]);
  assert.deepEqual(page.shuffled(), [1, 2, 3, 4]);
  assert.equal(page.sort(), own);
});

test("a short drop moves nothing, however many there are", (t) => {
  const page = open(t);
  for (let drop = 0; drop < 3; drop++) {
    page.connect(false);
    page.pass(3000);
    page.connect(true);
    page.pass(3000);
  }
  page.pass(10_000);
  assert.deepEqual(page.shown(), [1, 2, 3, 4]);
});

test("the list waits for a scroll to rest, and forgets a drop that ended meanwhile", (t) => {
  const page = open(t);
  page.list().onScrollBeginDrag();
  page.connect(false);
  page.pass(10_000);
  assert.deepEqual(page.shown(), [1, 2, 3, 4]);
  page.connect(true);
  page.list().onScrollEndDrag();
  page.pass(100);
  assert.deepEqual(page.shown(), [1, 2, 3, 4]);
  page.list().onScrollBeginDrag();
  page.connect(false);
  page.pass(5000);
  page.list().onMomentumScrollBegin();
  page.list().onScrollEndDrag();
  page.pass(100);
  assert.deepEqual(page.shown(), [1, 2, 3, 4]);
  act(() => page.list().onMomentumScrollEnd());
  assert.deepEqual(page.shown(), [2, 4, 1, 3]);
});

test("an open selection holds the list", (t) => {
  const page = open(t);
  page.select(true);
  page.connect(false);
  page.pass(10_000);
  assert.deepEqual(page.shown(), [1, 2, 3, 4]);
  page.select(false);
  page.pass(4000);
  assert.deepEqual(page.shown(), [2, 4, 1, 3]);
});

test("a list opened offline opens in that order", (t) => {
  phone.online = false;
  const page = open(t);
  assert.deepEqual(page.shown(), [2, 4, 1, 3]);
});

test("a list the owner ordered never moves", (t) => {
  phone.online = false;
  const page = open(t, { kind: "playlist", id: "7" });
  page.pass(10_000);
  assert.deepEqual(page.shown(), [1, 2, 3, 4]);
});

test("a screen left mid-fling, whose end it never hears, takes its order anyway", (t) => {
  const page = open(t);
  page.list().onScrollBeginDrag();
  page.list().onMomentumScrollBegin();
  page.list().onScrollEndDrag();
  page.connect(false);
  page.pass(5000);
  assert.deepEqual(page.shown(), [1, 2, 3, 4]);
  act(() => phone.blur());
  assert.deepEqual(page.shown(), [2, 4, 1, 3]);
});
