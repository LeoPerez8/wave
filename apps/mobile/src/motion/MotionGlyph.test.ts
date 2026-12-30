import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import { installWhenFreeScheduler } from "../lib/backgroundWorkTurns.ts";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const cleanupNames: string[] = [];
installWhenFreeScheduler((run, name) => {
  cleanupNames.push(name);
  return () => {};
});

const shared = "(globalThis.__waveMotionGlyph ??= { reduced: false })";
const reanimated = `export * from ${JSON.stringify(countingReanimated)}; export { default } from ${JSON.stringify(countingReanimated)}; export const useReducedMotion = () => ${shared}.reduced;`;
const [{ MotionGlyph }] = await loadWithStubs<[typeof import("./MotionGlyph.tsx")]>(
  [import.meta.resolve("./MotionGlyph.tsx")],
  {
    ...nativeStubs(),
    "react-native-reanimated": stubModule(reanimated),
  },
);

const First = ({ color }: { color?: string }) => createElement("glyph", { name: "first", color });
const Second = ({ color }: { color?: string }) => createElement("glyph", { name: "second", color });

test("a changed glyph retains the outgoing icon as a snapshot and reduced motion swaps immediately", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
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
    assert.deepEqual(
      renderer.root.findAll((node) => String(node.type) === "glyph").map((node) => node.props.name),
      ["first", "second"],
    );
    assert.equal(timedAnimations(), 1);
    assert.deepEqual(
      (globalThis as unknown as { __waveTimedDurations: number[] }).__waveTimedDurations.slice(-1),
      [180],
    );

    scope.reduced = true;
    await act(() =>
      renderer.update(
        createElement(MotionGlyph, { icon: Second, size: 24, color: "teal", strokeWidth: 2 }),
      ),
    );
    assert.equal(timedAnimations(), 1);
    assert.deepEqual(
      renderer.root.findAll((node) => String(node.type) === "glyph").map((node) => node.props),
      [{ name: "second", color: "teal" }],
    );
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(cleanupNames, ["Motion glyph cleanup"]);
  } finally {
    scope.reduced = false;
    await act(() => renderer.unmount());
  }
});

test("a reduced-motion mount does not queue glyph cleanup without outgoing layers", async () => {
  const scope = (globalThis as unknown as { __waveMotionGlyph?: { reduced: boolean } })
    .__waveMotionGlyph!;
  scope.reduced = true;
  const before = cleanupNames.length;
  let renderer!: ReturnType<typeof create>;
  await act(() => {
    renderer = create(
      createElement(MotionGlyph, { icon: First, size: 24, color: "white", strokeWidth: 2 }),
    );
  });
  try {
    assert.equal(cleanupNames.length, before);
  } finally {
    scope.reduced = false;
    await act(() => renderer.unmount());
  }
});

test("a color-only change crossfades the ink and retires the old snapshot", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const scope = (globalThis as unknown as { __waveMotionGlyph: { reduced: boolean } })
    .__waveMotionGlyph;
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
        createElement(MotionGlyph, { icon: First, size: 24, color: "teal", strokeWidth: 2 }),
      ),
    );
    assert.deepEqual(
      renderer.root
        .findAll((node) => String(node.type) === "glyph")
        .map((node) => node.props.color),
      ["white", "teal"],
    );
    assert.equal(timedAnimations(), 1);
    await act(() => t.mock.timers.tick(180));
    assert.deepEqual(
      renderer.root
        .findAll((node) => String(node.type) === "glyph")
        .map((node) => node.props.color),
      ["teal"],
    );
  } finally {
    scope.reduced = false;
    await act(() => renderer.unmount());
  }
});
