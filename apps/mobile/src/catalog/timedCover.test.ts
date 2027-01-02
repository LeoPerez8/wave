/** A recycled row's covers are each timed for the app log (#2891). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Activity, createElement, type ActivityProps } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

const told: string[] = [];
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, timedCoverTold: told });

const [{ TimedCover }] = await loadWithStubs<[typeof import("./TimedCover.tsx")]>(
  [import.meta.resolve("./TimedCover.tsx")],
  {
    ...nativeStubs("android"),
    "expo-image": stubModule(`export const Image = "image";`),
    "@/log/coverLoadLog": stubModule(`
      let count = 0;
      const told = globalThis.timedCoverTold;
      export const coverAsked = () => {
        const row = ++count;
        told.push(row + " asked");
        return {
          started: () => told.push(row + " started"),
          loaded: (address, cache) => told.push(row + " loaded " + address + " " + cache),
          failed: () => told.push(row + " failed"),
          left: () => told.push(row + " left"),
        };
      };
    `),
  },
);

test("each song a row shows is timed once, and a better address of its cover isn't", async () => {
  let shown = 0;
  const cover = (key: string, address: string) =>
    createElement(TimedCover, {
      recyclingKey: key,
      address,
      onLoad: () => shown++,
    });
  let tree!: ReactTestRenderer;
  await act(() => void (tree = create(cover("a", "https://a"))));
  const image = () => tree.root.find(({ type }) => String(type) === "image").props;
  const load = (url: string) => image()["onLoad"]({ cacheType: "none", source: { url } });
  await act(() => {
    image()["onLoadStart"]();
    load("https://a");
  });
  assert.deepEqual(told.splice(0), ["1 asked", "1 started", "1 loaded https://a none"]);
  assert.equal(shown, 1, "the screen's own handler still hears it");
  await act(() => tree.update(cover("a", "content://a")));
  assert.deepEqual(told.splice(0), []);
  await act(() => tree.update(cover("b", "https://b")));
  assert.deepEqual(told.splice(0), ["1 left", "2 asked"]);
  await act(() => image()["onError"]());
  await act(() => tree.unmount());
  assert.deepEqual(told.splice(0), ["2 failed", "2 left"]);
});

test("a song with the cover already drawn, or a screen shown again, starts no wait", async () => {
  const cover = (key: string, address: string) =>
    createElement(TimedCover, { recyclingKey: key, address, onLoad: () => {} });
  const page = (mode: "visible" | "hidden", key: string) =>
    createElement(Activity, { mode } as ActivityProps, cover(key, "https://a"));
  let tree!: ReactTestRenderer;
  await act(() => void (tree = create(page("visible", "a"))));
  const image = () => tree.root.find(({ type }) => String(type) === "image").props;
  await act(() => image()["onLoad"]({ cacheType: "none", source: { url: "https://a" } }));
  told.length = 0;
  // Another song of the same album: Android keeps the picture and tells nothing.
  await act(() => tree.update(page("visible", "b")));
  await act(() => tree.update(page("hidden", "b")));
  await act(() => tree.update(page("visible", "b")));
  assert.deepEqual(
    told.splice(0).filter((line) => line.endsWith("asked")),
    [],
  );
  await act(() => tree.unmount());
});

test("a cover that arrives after its row moved on isn't the next song's", async () => {
  const cover = (key: string, address: string) =>
    createElement(TimedCover, { recyclingKey: key, address, onLoad: () => {} });
  let tree!: ReactTestRenderer;
  await act(() => void (tree = create(cover("a", "https://a"))));
  await act(() => tree.update(cover("b", "https://b")));
  told.length = 0;
  const load = (url: string) =>
    tree.root
      .find(({ type }) => String(type) === "image")
      .props["onLoad"]({ cacheType: "none", source: { url } });
  await act(() => load("https://a"));
  assert.deepEqual(told.splice(0), []);
  await act(() => load("https://b"));
  assert.match(told.splice(0).join(), /loaded https:\/\/b none$/);
  await act(() => tree.unmount());
});

test("a kept album file still closes the wait after its row moves to another song", async () => {
  const cover = (key: string, address: string) =>
    createElement(TimedCover, { recyclingKey: key, address, onLoad: () => {} });
  let tree!: ReactTestRenderer;
  await act(() => void (tree = create(cover("song-one", "content://album-k"))));
  await act(() => tree.update(cover("song-two", "https://network-cover")));
  // The row finds the album's kept file for the new song before the network cover loads.
  await act(() => tree.update(cover("song-two", "content://album-k")));
  told.length = 0;
  const load = (url: string) =>
    tree.root
      .find(({ type }) => String(type) === "image")
      .props["onLoad"]({ cacheType: "none", source: { url } });
  await act(() => load("content://album-k"));
  assert.match(told.splice(0).join(), /loaded content:\/\/album-k none$/);
  await act(() => tree.unmount());
});

test("a late load from two songs back isn't the newest song's cover", async () => {
  const cover = (key: string, address: string) =>
    createElement(TimedCover, { recyclingKey: key, address, onLoad: () => {} });
  let tree!: ReactTestRenderer;
  await act(() => void (tree = create(cover("song-a", "https://a"))));
  await act(() => tree.update(cover("song-b", "https://b")));
  await act(() => tree.update(cover("song-c", "https://c")));
  told.length = 0;
  const load = (url: string) =>
    tree.root
      .find(({ type }) => String(type) === "image")
      .props["onLoad"]({ cacheType: "none", source: { url } });
  await act(() => load("https://a"));
  assert.deepEqual(told.splice(0), []);
  await act(() => load("https://c"));
  assert.match(told.splice(0).join(), /loaded https:\/\/c none$/);
  await act(() => tree.unmount());
});
