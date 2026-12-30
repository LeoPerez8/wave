import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const shared = "(globalThis.__waveMotionGlyph ??= { reduced: false })";
const reanimated = `export * from ${JSON.stringify(countingReanimated)}; export { default } from ${JSON.stringify(countingReanimated)}; export const useReducedMotion = () => ${shared}.reduced;`;
const [{ MotionGlyph }] = await loadWithStubs<[typeof import("./MotionGlyph.tsx")]>(
  [import.meta.resolve("./MotionGlyph.tsx")],
  {
    ...nativeStubs(),
    "react-native-reanimated": stubModule(reanimated),
  },
);

const First = () => null;
const Second = () => null;

test("a changed glyph eases in once, while reduced motion swaps it immediately", async () => {
  const global = globalThis as unknown as { __waveMotionGlyph?: { reduced: boolean } };
  const scope = (global.__waveMotionGlyph ??= { reduced: false });
  scope.reduced = false;
  resetTimedAnimations();
  let renderer!: ReturnType<typeof create>;
  await act(() => {
    renderer = create(
      createElement(MotionGlyph, { icon: First, size: 24, color: "white", strokeWidth: 2 }),
    );
  });
  try {
    await act(() =>
      renderer.update(
        createElement(MotionGlyph, { icon: Second, size: 24, color: "white", strokeWidth: 2 }),
      ),
    );
    assert.equal(timedAnimations(), 1);
    assert.deepEqual(
      (globalThis as unknown as { __waveTimedDurations: number[] }).__waveTimedDurations.slice(-1),
      [180],
    );

    scope.reduced = true;
    await act(() =>
      renderer.update(
        createElement(MotionGlyph, { icon: First, size: 24, color: "white", strokeWidth: 2 }),
      ),
    );
    assert.equal(timedAnimations(), 1);
  } finally {
    scope.reduced = false;
    await act(() => renderer.unmount());
  }
});
