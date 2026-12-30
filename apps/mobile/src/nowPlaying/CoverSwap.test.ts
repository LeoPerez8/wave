import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const react = JSON.stringify(import.meta.resolve("react"));
const scope = { reduced: false, playing: true, listeners: new Set<() => void>() };
Object.assign(globalThis, { __waveCoverSwap: scope });

const [{ CoverSwap }, { mixStarted, mixEnded }] = await loadWithStubs<
  [typeof import("./CoverSwap.tsx"), typeof import("../playback/mix.ts")]
>([import.meta.resolve("./CoverSwap.tsx"), import.meta.resolve("../playback/mix.ts")], {
  ...nativeStubs(),
  "@/motion/Liquid": stubModule(`
    import { createElement } from ${react};
    export const LiquidSwap = (props) => createElement("liquid", props);
  `),
  "@/motion/motionDuration": stubModule(
    `export const useReducedMotion = () => globalThis.__waveCoverSwap.reduced;`,
  ),
  "@/playback/Player": stubModule(`
    const scope = globalThis.__waveCoverSwap;
    export const playbackState = {
      get: () => ({ isPlaying: scope.playing }),
      subscribe: (listener) => { scope.listeners.add(listener); return () => scope.listeners.delete(listener); },
    };
  `),
  "react-native-reanimated": stubModule(`
    import { createElement } from ${react};
    const fade = (name) => ({ duration: (ms) => ({ reduceMotion: () => name + " " + ms }) });
    export const FadeIn = fade("in");
    export const FadeOut = fade("out");
    export const ReduceMotion = { Never: "never" };
    export const LayoutAnimationConfig = ({ children }) => children;
    export default { View: (props) => createElement("fading", props) };
  `),
});

const mix = (itemId: string, startedAt: number, overlapMs = 7000) => ({
  itemId,
  startedAt,
  overlapMs,
  beatInMs: null,
  periodMs: null,
});
const cover = (song: string) =>
  createElement(CoverSwap, { song, order: 0, shown: true } as never, song);

const shown = (run: (tree: ReactTestRenderer) => void) => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(cover("a"));
  });
  try {
    run(tree);
  } finally {
    act(() => tree.unmount());
  }
};

test("the liquid gets the mix with its own song, holds with a pause and loses it on a cut", () => {
  shown((tree) => {
    const liquid = () => tree.root.findByType("liquid" as never).props;
    act(() => mixStarted(mix("b", 1)));
    assert.equal(liquid().mix, undefined, "the song leaving isn't the mix's");
    act(() => tree.update(cover("b")));
    assert.equal(liquid().mix.startedAt, 1);
    assert.equal(liquid().held, false);
    act(() => {
      scope.playing = false;
      for (const listener of scope.listeners) listener();
    });
    assert.equal(liquid().held, true);
    act(() => mixEnded());
    assert.equal(liquid().mix, undefined);
    scope.playing = true;
  });
});

test("with animations removed a mix fades, for 2 s at most, and any other change just lands", () => {
  scope.reduced = true;
  try {
    shown((tree) => {
      const fading = () => tree.root.findByType("fading" as never);
      const first = fading();
      act(() => tree.update(cover("b")));
      assert.equal(fading(), first, "the cover changes in place");
      act(() => mixStarted(mix("c", 2)));
      assert.equal(fading().props.exiting, "out 2000");
      act(() => tree.update(cover("c")));
      assert.equal(fading().props.entering, "in 2000");
      assert.equal(fading().props.exiting, undefined);
      act(() => mixEnded());
      act(() => tree.update(cover("d")));
      assert.equal(fading().props.entering, undefined);
      // Songs that only meet have no time to fade over.
      act(() => mixStarted(mix("e", 3, 0)));
      act(() => tree.update(cover("e")));
      assert.equal(fading().props.entering, undefined);
      act(() => mixEnded());
    });
  } finally {
    scope.reduced = false;
  }
});
