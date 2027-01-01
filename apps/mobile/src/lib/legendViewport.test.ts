import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, createRef } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LegendListRef } from "@legendapp/list/react-native";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import { AnimatedLegendList, laidOut } from "../perf/phoneLegendList.ts";

test("an equal order releases its old cell index without materializing every row", () => {
  const ref = createRef<LegendListRef>();
  const ids = Array.from({ length: 1024 }, (_, i) => i + 1);
  let calls = 0;
  let owner = 0;
  const drawn = (data: number[], revision: number, epoch: (key: string) => string = String) =>
    createElement(AnimatedLegendList<number>, {
      ref,
      data,
      recycleItems: true,
      estimatedItemSize: 56,
      getFixedItemSize: () => 56,
      renderItem: () => null,
      keyExtractor: Object.assign(
        (item: number) => {
          calls++;
          return epoch(String(item));
        },
        {
          waveHeight: 56,
          waveEpoch: epoch,
          waveViewport:
            revision === 0
              ? undefined
              : {
                  epoch,
                  height: 56,
                  data,
                  get(key: string) {
                    owner = revision;
                    const i = Number.parseInt(key, 10) - 1;
                    return epoch(String(data[i])) === key && data[i] !== undefined ? i : undefined;
                  },
                },
        },
      ),
    });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(drawn(ids, 1));
  });
  try {
    assert.ok(calls < ids.length);
    assert.equal(ref.current!.getState().positionByKey("1024"), 1023 * 56);
    assert.equal(owner, 1);
    act(() => tree.update(drawn(ids.slice(), 2)));
    owner = 0;
    assert.equal(ref.current!.getState().indexByKey("1024"), 1023);
    assert.equal(owner, 2);
    assert.ok(calls < ids.length);
    const filtered = ids.slice();
    for (const revision of [0, 3, 4]) {
      act(() => tree.update(drawn(revision === 4 ? filtered.slice() : filtered, revision)));
      owner = 0;
      assert.equal(ref.current!.getState().positionByKey("1024"), 1023 * 56);
      assert.equal(owner, revision);
    }
    const turned = (key: string) => (key === "1" ? key : key + "~");
    act(() => tree.update(drawn(ids, 5, turned)));
    assert.equal(ref.current!.getState().indexByKey("1"), 0);
    assert.equal(ref.current!.getState().indexByKey("1024"), undefined);
    assert.equal(ref.current!.getState().indexByKey("1024~"), 1023);
    act(() => tree.update(drawn(ids, 6)));
    assert.equal(ref.current!.getState().indexByKey("1024~"), undefined);
    assert.equal(ref.current!.getState().indexByKey("1024"), 1023);
  } finally {
    act(() => tree.unmount());
  }
});

const screen = { fontScale: 1, width: 400 };
Object.assign(globalThis, { __viewportScreen: screen });
const [{ useLegendListRef }] = await loadWithStubs<[typeof import("./legendListRef.ts")]>(
  [import.meta.resolve("./legendListRef.ts")],
  {
    "react-native": stubModule(
      "export const useWindowDimensions = () => globalThis.__viewportScreen;",
    ),
  },
);

for (const indexed of [false, true]) {
  test(`text resize keeps the first visible song with the default scroll policy (${indexed ? "indexed" : "filtered"})`, async () => {
    const ref = createRef<LegendListRef>();
    const data = Array.from({ length: 512 }, (_, i) => i + 1);
    const Parent = ({ height }: { height: number }) => {
      const list = useLegendListRef(ref);
      const keyExtractor = Object.assign((id: number) => String(id), {
        waveHeight: height,
        waveEpoch: String,
        waveViewport: indexed
          ? { height, epoch: String, data, get: (key: string) => Number(key) - 1 }
          : undefined,
      });
      return createElement(AnimatedLegendList<number>, {
        ref: list,
        data,
        keyExtractor,
        recycleItems: true,
        estimatedItemSize: height,
        getFixedItemSize: () => height,
        renderItem: () => null,
      });
    };
    let tree!: ReactTestRenderer;
    const previous = laidOut.row;
    laidOut.row = 56;
    act(() => {
      tree = create(createElement(Parent, { height: 56 }));
    });
    try {
      await act(() => new Promise<void>((done) => setTimeout(done, 50)));
      act(() =>
        tree.root
          .find(({ type }) => String(type) === "scroll")
          .props["onScroll"]({
            nativeEvent: {
              contentOffset: { x: 0, y: 5607 },
              contentSize: { width: 400, height: data.length * 56 },
              layoutMeasurement: { width: 400, height: 800 },
            },
          }),
      );
      assert.equal(ref.current!.getState().start, 100);
      screen.fontScale = 89 / 56;
      laidOut.row = 89;
      act(() => tree.update(createElement(Parent, { height: 89 })));
      assert.equal(ref.current!.getState().start, 100);
      assert.equal(ref.current!.getState().positionAtIndex(100), 8900);
    } finally {
      act(() => tree.unmount());
      laidOut.row = previous;
      screen.fontScale = 1;
    }
  });
}
