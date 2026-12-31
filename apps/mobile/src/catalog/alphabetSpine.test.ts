import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { dateSpineEntries, spineEntries, sortKey, type IndexEntry } from "@wave/core";

import {
  animationCounts,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Pan {
  readonly onBegin: (event: { y: number }) => void;
  readonly onUpdate: (event: { y: number }) => void;
  readonly onFinalize: () => void;
}
const phone = globalThis as unknown as {
  __spinePan: Pan;
  __waveTimingDone?: (finished: boolean) => void;
};

const [{ AlphabetSpine }] = await loadWithStubs<[typeof import("./AlphabetSpine.tsx")]>(
  [import.meta.resolve("./AlphabetSpine.tsx")],
  {
    ...nativeStubs(),
    "react-native-svg": stubModule(
      ["Svg", "Defs", "LinearGradient", "Rect", "Stop"]
        .map((name) => `export const ${name} = "${name}";`)
        .join("\n"),
    ),
    "react-native-gesture-handler": stubModule(`
      export const usePanGesture = (config) => (globalThis.__spinePan = config);
      export const GestureDetector = ({ children }) => children;
    `),
    "react-native-worklets": stubModule(
      `export const scheduleOnRN = (run, ...args) => run(...args);`,
    ),
    "@/chrome/chrome": stubModule(`export const useChromeInset = () => 0;`),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#000000";`),
    "@/components/Text": stubModule(`export const Text = "word";`),
  },
);

const letters = spineEntries(
  [..."ABCDEFGHIJKLMNOPQRSTUVWX"].map((letter) => sortKey(`${letter}x`)),
);
const months = dateSpineEntries(
  Array.from({ length: 30 }, (_, at) => new Date(2026, Math.floor(at / 10), 5).getTime()),
);

const open = async (entries: readonly IndexEntry[]) => {
  const jumps: string[] = [];
  const spine = (now: readonly IndexEntry[]) =>
    createElement(AlphabetSpine, {
      entries: now,
      onJump: (entry) => jumps.push(entry.letter),
      topRow: () => 0,
    });
  let view!: ReactTestRenderer;
  await act(() => {
    view = create(spine(entries));
  });
  const frame = view.root.findAll((node) => typeof node.props.onLayout === "function")[0]!;
  await act(() => frame.props.onLayout({ nativeEvent: { layout: { height: 700 } } }));
  const words = () =>
    view.root
      .findAll((node) => (node.type as unknown) === "word")
      .map((node) => node.props.children as string);
  return {
    jumps,
    words,
    show: (now: readonly IndexEntry[]) => act(() => view.update(spine(now))),
    veiled: () => view.root.findAll((node) => (node.type as unknown) === "Svg").length > 0,
    leave: () => act(() => view.unmount()),
  };
};
/** The finger's height over a place: the rail starts a cell above the first. */
const over = (place: number) => ({ y: 8 + place * 16 + 8 });

for (const [kind, entries] of [
  ["letters", letters],
  ["months", months],
] as const)
  test(`${kind} curve only while a finger holds the spine, each word drawn once`, async () => {
    resetAnimationCounts();
    const spine = await open(entries);
    const still = spine.words();
    const atRest = animationCounts().animatedStyles;
    assert.equal(spine.veiled(), false);

    await act(() => phone.__spinePan.onBegin(over(1)));
    assert.equal(spine.veiled(), true);
    assert.deepEqual(spine.words(), still, "the spine's own words make way for the curve's");
    assert.ok(animationCounts().animatedStyles > atRest);
    await act(() => phone.__spinePan.onUpdate(over(2)));
    assert.deepEqual(spine.jumps, [entries[1]!.letter, entries[2]!.letter]);

    await act(() => {
      phone.__spinePan.onFinalize();
      phone.__waveTimingDone?.(true);
    });
    assert.equal(spine.veiled(), false, "closed, it is gone");
    assert.deepEqual(spine.words(), still);
    await spine.leave();
  });

test("another order gathers the old places into the new ones, and then only those are there", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const spine = await open(letters);
  const old = spine.words();
  await spine.show(months);
  assert.deepEqual(spine.words(), ["Jan", "Feb", "Mar", ...old]);
  await act(() => t.mock.timers.tick(1000));
  assert.deepEqual(spine.words(), ["Jan", "Feb", "Mar"]);
  await spine.leave();
});
