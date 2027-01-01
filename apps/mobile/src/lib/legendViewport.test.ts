import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, createRef } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LegendListRef } from "@legendapp/list/react-native";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import { AnimatedLegendList, laidOut, native } from "../perf/phoneLegendList.ts";

test("an equal order releases its old cell index without materializing every row", () => {
  const ref = createRef<LegendListRef>();
  const ids = Array.from({ length: 1024 }, (_, i) => i + 1);
  let calls = 0;
  let owner = 0;
  const drawn = (
    data: number[],
    revision: number,
    epoch: (key: string) => string = String,
    height = 56,
  ) =>
    createElement(AnimatedLegendList<number>, {
      ref,
      data,
      recycleItems: true,
      estimatedItemSize: height,
      getFixedItemSize: () => height,
      renderItem: () => null,
      keyExtractor: Object.assign(
        (item: number) => {
          calls++;
          return epoch(String(item));
        },
        {
          waveHeight: height,
          waveEpoch: epoch,
          waveViewport:
            revision === 0
              ? undefined
              : {
                  epoch,
                  height,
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
    // No parent resize hook here. The engine must still replace the old geometry.
    act(() => tree.update(drawn(ids, 7, String, 89)));
    assert.equal(ref.current!.getState().positionByKey("1024"), 1023 * 89);
    assert.equal(owner, 7);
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

for (const change of ["stable", "append", "reorder", "remove", "toggle", "epoch", "truncate"]) {
  for (const indexed of [false, true]) {
    for (const [from, to, offset] of [
      [56, 89, 5607],
      [89, 56, 8930],
    ] as const) {
      test(`${change} during text resize from ${from} to ${to} respects the visible range (${indexed ? "indexed" : "filtered"})`, async () => {
        const ref = createRef<LegendListRef>();
        const original = Array.from({ length: 512 }, (_, i) => i + 1);
        const updated =
          change === "truncate"
            ? original.slice(0, 30)
            : change === "append"
              ? [...original, 513]
              : change === "reorder"
                ? original.toReversed()
                : change === "remove"
                  ? original.slice(1)
                  : original;
        const turned = (key: string) => key + "~";
        const Parent = ({ height }: { height: number }) => {
          const list = useLegendListRef(ref);
          const data = height === from ? original : updated;
          const epoch = height === to && change === "epoch" ? turned : String;
          const eligible = height === to && change === "toggle" ? !indexed : indexed;
          const keyExtractor = Object.assign((id: number) => epoch(String(id)), {
            waveHeight: height,
            waveEpoch: epoch,
            waveViewport: eligible
              ? {
                  height,
                  epoch,
                  data,
                  get: (key: string) => {
                    const i = data.indexOf(Number.parseInt(key, 10));
                    return i >= 0 && epoch(String(data[i])) === key ? i : undefined;
                  },
                }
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
        const requests: number[] = [];
        const scrollTo = native.scrollTo;
        native.scrollTo = ({ y }) => requests.push(y);
        const marker = (): number =>
          tree.root.find(
            ({ type, props }) => String(type) === "view" && props["style"]?.height === 10_000_000,
          ).props["style"].top;
        screen.fontScale = from / 56;
        laidOut.row = from;
        act(() => {
          tree = create(createElement(Parent, { height: from }));
        });
        try {
          await act(() => new Promise<void>((done) => setTimeout(done, 50)));
          act(() =>
            tree.root
              .find(({ type }) => String(type) === "scroll")
              .props["onScroll"]({
                nativeEvent: {
                  contentOffset: { x: 0, y: offset },
                  contentSize: { width: 400, height: original.length * from },
                  layoutMeasurement: { width: 400, height: 800 },
                },
              }),
          );
          assert.equal(ref.current!.getState().start, 100);
          const before = marker();
          requests.length = 0;
          screen.fontScale = to / 56;
          laidOut.row = to;
          act(() => tree.update(createElement(Parent, { height: to })));
          if (change === "truncate") {
            await act(() => new Promise<void>((done) => setTimeout(done, 100)));
            const scroll = tree.root.find(({ type }) => String(type) === "scroll");
            act(() =>
              scroll.props["onScrollBeginDrag"]({
                nativeEvent: { contentOffset: { x: 0, y: updated.length * to - 800 } },
              }),
            );
            act(() =>
              scroll.props["onScroll"]({
                nativeEvent: {
                  contentOffset: { x: 0, y: 3 * to + 1 },
                  contentSize: { width: 400, height: updated.length * to },
                  layoutMeasurement: { width: 400, height: 800 },
                },
              }),
            );
            assert.equal(ref.current!.getState().start, 3);
            // Legend List retries an absent index for 800 ms before scrolling anyway.
            await act(() => new Promise<void>((done) => setTimeout(done, 830)));
            assert.equal(ref.current!.getState().start, 3);
            assert.equal(marker(), before);
            assert.deepEqual(requests, []);
            return;
          }
          assert.equal(ref.current!.getState().start, 100);
          await act(() => new Promise<void>((done) => setTimeout(done, 60)));
          assert.equal(ref.current!.getState().start, 100);
          assert.equal(ref.current!.getState().positionAtIndex(100), 100 * to);
          assert.equal(
            ref.current!.getState().indexByKey(change === "epoch" ? "101~" : "101"),
            updated.indexOf(101),
          );
          // Android also offsets the scroll by the movement of the maintained child.
          const delta = marker() - before;
          assert.equal(delta, 0);
          assert.deepEqual(requests, [100 * to]);
          assert.equal((requests.at(-1) ?? offset) + delta, 100 * to);
        } finally {
          act(() => tree.unmount());
          native.scrollTo = scrollTo;
          laidOut.row = previous;
          screen.fontScale = 1;
        }
      });
    }
  }
}
