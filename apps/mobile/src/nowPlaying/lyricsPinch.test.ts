import assert from "node:assert/strict";
import { test } from "node:test";
import { type ComponentProps, type ComponentType, createElement, useEffect } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The lyrics' size follows the kept size (another phone's included), except while a
// pinch is held (docs/spec.md, "Lyrics size"): the fingers own it until they leave.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));

interface Pinch {
  onUpdate: (event: { scale: number; focalY: number }) => void;
  onFinalize: () => void;
}
interface Scope {
  pinch: Pinch | null;
  native: Record<string, unknown> | null;
  setKept: ((scale: number) => void) | null;
}
const SCOPE_KEY = "__waveLyricsPinch";
const scope = (): Scope => {
  const global = globalThis as unknown as Record<string, Scope | undefined>;
  return (global[SCOPE_KEY] ??= { pinch: null, native: null, setKept: null });
};
scope();
const shared = `globalThis.${SCOPE_KEY}`;

const [{ PinchableLyrics, useLyricsScaleValue }] = await loadWithStubs<
  [typeof import("./LyricsPinch.tsx")]
>([import.meta.resolve("./LyricsPinch.tsx")], {
  ...nativeStubs(),
  "react-native-reanimated": stubModule(`
    import { useState, createElement } from ${react};
    export const makeMutable = initial => {
      let value = initial;
      return { get: () => value, set: next => { value = next; } };
    };
    export const useSharedValue = initial => useState(() => makeMutable(initial))[0];
    export const useAnimatedStyle = read => read();
    export const useScrollOffset = () => makeMutable(0);
    export const scrollTo = () => {};
    const ScrollView = props => createElement("scroll", props);
    export default { ScrollView };
  `),
  "react-native-worklets": stubModule(`
    export const scheduleOnRN = (fn, ...args) => fn(...args);
    export const scheduleOnUI = (fn, ...args) => fn(...args);
  `),
  "react-native-gesture-handler": stubModule(`
    import { createElement } from ${react};
    export const usePinchGesture = config => { ${shared}.pinch = config; return config; };
    export const useNativeGesture = config => { ${shared}.native = config; return config; };
    export const GestureDetector = ({ gesture, children }) => createElement("detector", { gesture }, children);
  `),
  "@/catalog/grid": stubModule(`export const CELL = 8;`),
  "@/settings/lyricsScale": stubModule(`
    import { useSyncExternalStore } from ${react};
    let kept = 1;
    const listeners = new Set();
    const set = next => { kept = next; for (const listener of listeners) listener(); };
    ${shared}.setKept = set;
    export const setLyricsScale = set;
    export const useLyricsScale = () =>
      useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, () => kept);
  `),
});

const render = async () => {
  const seen: { scale: { get: () => number } | null } = { scale: null };
  const onScale = (scale: { get: () => number }) => {
    seen.scale = scale;
  };
  function Lyrics({ onScale }: { onScale: (scale: { get: () => number }) => void }) {
    const scale = useLyricsScaleValue();
    useEffect(() => onScale(scale), [onScale, scale]);
    const props: Omit<ComponentProps<typeof PinchableLyrics>, "children"> = {
      scale,
      scroll: {} as never,
      sungTop: null,
      linesTop: { get: () => 0 } as never,
    };
    // The test renders no lines, so the pinch area gets no children.
    return createElement(PinchableLyrics as ComponentType<typeof props>, props);
  }
  let renderer: ReturnType<typeof create> | undefined;
  await act(() => {
    renderer = create(createElement(Lyrics, { onScale }));
  });
  return { renderer: renderer!, scale: () => seen.scale!.get() };
};

test("another phone's size shows when no pinch is held", async () => {
  await act(() => scope().setKept!(1));
  const { renderer, scale } = await render();
  try {
    await act(() => scope().setKept!(1.5));
    assert.equal(scale(), 1.5);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a size arriving mid-pinch doesn't move the lyrics; the pinch's size is kept when the fingers leave", async () => {
  await act(() => scope().setKept!(1));
  const { renderer, scale } = await render();
  try {
    const pinch = scope().pinch!;
    pinch.onUpdate({ scale: 1.4, focalY: 10 });
    const pinched = scale();
    assert.ok(pinched > 1, "the pinch grew the lyrics");

    await act(() => scope().setKept!(0.8));
    assert.equal(scale(), pinched, "mid-pinch, the arriving size is skipped");

    await act(() => pinch.onFinalize());
    assert.equal(scale(), pinched, "the pinch's size is the one kept");
  } finally {
    await act(() => renderer.unmount());
  }
});

test("the scroll view's native gesture yields to the pinch, whatever way the fingers move", async () => {
  const { renderer } = await render();
  try {
    // A drag of the lyrics is RNGH's native gesture, not a lock the scroll view takes
    // past the touch slop: that lock cancelled a pinch whose fingers moved up or down.
    const native = scope().native!;
    assert.ok(native, "the scroll view has a native gesture");
    assert.equal(native.disallowInterruption, true, "a tap doesn't stop a scroll");
    assert.equal(native.yieldsToContinuousGestures, true, "a pinch takes the touch from a scroll");
    const detector = renderer.root.find(
      (node) => node.type === ("detector" as never) && node.props.gesture === native,
    );
    assert.equal(
      detector.findAllByType("scroll" as never).length,
      1,
      "the scroll view sits in the native gesture's detector",
    );
  } finally {
    await act(() => renderer.unmount());
  }
});
