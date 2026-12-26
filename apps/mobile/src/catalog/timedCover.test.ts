/** A recycled row's covers are each timed for the app log (#2891). */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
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
  await act(() => {
    image()["onLoadStart"]();
    image()["onLoad"]({ cacheType: "none" });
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
