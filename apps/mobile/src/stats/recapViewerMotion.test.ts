import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
  timedAnimations,
  resetTimedAnimations,
} from "../perf/renderHarness.ts";

const place = { left: 0, top: 80, right: 360, bottom: 640 };
const phone = { rect: place, reduced: false };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __viewerPhone: phone });
const [{ CoverGrowing, useViewerArea }] = await loadWithStubs<
  [typeof import("./recapViewerMotion.tsx")]
>([import.meta.resolve("./recapViewerMotion.tsx")], {
  ...nativeStubs(),
  "react-native-reanimated": stubModule(`export * from "${countingReanimated}";
    export { default } from "${countingReanimated}";
    export const useReducedMotion = () => globalThis.__viewerPhone.reduced;`),
  "react-native-worklets": stubModule("export const scheduleOnRN = (fn, ...args) => fn(...args);"),
  "@/motion/measureRect": stubModule(
    "export const measureRectNow = () => globalThis.__viewerPhone.rect;",
  ),
  "@/catalog/grid": stubModule("export const CELL = 8;"),
});

test("full screen gives the posters their new room in one go and moves them there from the old", () => {
  const Viewer = ({ fullscreen }: { fullscreen: boolean }) => {
    const { area, view, onLayout } = useViewerArea(fullscreen, 6);
    return createElement("view", { ref: view, onLayout, area } as never);
  };
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(Viewer, { fullscreen: false }));
  });
  act(() =>
    tree.root
      .findByType("view" as never)
      .props.onLayout({ nativeEvent: { layout: { width: 360, height: 560 } } }),
  );
  const room = () => tree.root.findByType("view" as never).props.area;
  resetTimedAnimations();
  phone.rect = { left: 0, top: 0, right: 360, bottom: 800 };
  act(() => tree.update(createElement(Viewer, { fullscreen: true })));
  assert.deepEqual(room(), { width: 360, height: 800 }, "without waiting for its layout event");
  assert.equal(timedAnimations(), 2);
  phone.reduced = true;
  phone.rect = place;
  resetTimedAnimations();
  act(() => tree.update(createElement(Viewer, { fullscreen: false })));
  assert.deepEqual(room(), { width: 360, height: 560 });
  assert.equal(timedAnimations(), 0);
  phone.reduced = false;
  act(() => tree.unmount());
});

test("a grown cover leaves only once it is back, and at once with Remove animations", () => {
  const cover = { draw: () => "cover", from: undefined, edge: undefined };
  let gone = 0;
  const onGone = () => gone++;
  const draw = (open: boolean) =>
    createElement(CoverGrowing, { cover: { ...cover, open }, ground: "#000", onGone });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(draw(true));
  });
  const land = () =>
    act(() =>
      (globalThis as unknown as { __waveTimingDone: (done: boolean) => void }).__waveTimingDone(
        true,
      ),
    );
  land();
  assert.equal(gone, 0);
  act(() => tree.update(draw(false)));
  assert.equal(gone, 0);
  land();
  assert.equal(gone, 1);
  phone.reduced = true;
  act(() => tree.update(draw(true)));
  act(() => tree.update(draw(false)));
  assert.equal(gone, 2);
  phone.reduced = false;
  act(() => tree.unmount());
});

test("a cover grows from the picture its poster has, and the whole one comes over it once loaded", () => {
  const drawn: { size: number; ready?: ((uri: string | undefined) => void) | undefined }[] = [];
  const cover = {
    draw: (size: number, fit: string, ready?: (uri: string | undefined) => void) => {
      drawn.push({ size, ready });
      return createElement("cover", { size, fit } as never);
    },
    from: { x: 90, y: 200, size: 84, angle: 0, round: true },
    edge: 84,
    open: true,
  };
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(CoverGrowing, { cover, ground: "#000", onGone: () => {} }));
  });
  const covers = () =>
    tree.root.findAllByType("cover" as never).map(({ props }) => [props.size, props.fit]);
  assert.deepEqual(covers(), [[84, "cover"]]);
  act(() =>
    (globalThis as unknown as { __waveTimingDone: (done: boolean) => void }).__waveTimingDone(true),
  );
  assert.equal(covers().length, 2);
  assert.deepEqual(covers()[1]!.slice(1), ["contain"]);
  resetTimedAnimations();
  act(() => drawn.at(-1)!.ready!("file:///cover.jpg"));
  assert.equal(timedAnimations(), 1, "it comes in only once its picture has loaded");
  act(() => tree.unmount());
});
