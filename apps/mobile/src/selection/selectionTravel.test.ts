import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useContext } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";
import { buttonPart, GlassTakenContext, TRAVEL } from "./selectionTravel.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const phone = globalThis as { waveReduced?: boolean; waveFocused?: boolean };
const [{ SelectionLayer }, store] = await loadWithStubs<
  [typeof import("./SelectionLayer.tsx"), typeof import("./selection.ts")]
>([import.meta.resolve("./SelectionLayer.tsx"), import.meta.resolve("./selection.ts")], {
  ...nativeStubs(),
  "react-native-reanimated": stubModule(`
    export * from "${countingReanimated}";
    export { default } from "${countingReanimated}";
    export const useReducedMotion = () => globalThis.waveReduced === true;
    export const Easing = { linear: value => value };
    export const interpolate = (at, [from, to], [start, end]) =>
      start + (end - start) * Math.min(1, Math.max(0, (at - from) / (to - from)));
  `),
  "expo-router": stubModule("export const useIsFocused = () => globalThis.waveFocused !== false;"),
  "@/selection/selection": import.meta.resolve("./selection.ts"),
  // The chrome as far as what it reads: the count, while selecting and on the way out.
  "@/selection/SelectionChrome": stubModule(`
    import { createElement } from ${react};
    import { useSelectionSummary } from ${JSON.stringify(import.meta.resolve("./selection.ts"))};
    export const SelectionChrome = () => createElement("bar", { count: useSelectionSummary()?.count });
  `),
});

const songs = {};
const start = () =>
  store.startSelection(
    songs,
    { items: () => ["a", "b"], keyOf: (key: string) => key, target: () => null },
    "a",
  );
/** The tab bar as far as its glass, which stands down for the bar's. */
const Player = () => createElement("player", { glass: !useContext(GlassTakenContext) } as object);
const glasses = (tree: ReactTestRenderer) =>
  tree.root.findAll(({ type, props }) => (type as unknown) === "bar" || props["glass"] === true)
    .length;
const shown = (tree: ReactTestRenderer) =>
  ["bar", "player"].filter((type) => tree.root.findAllByType(type as never).length > 0);
const count = (tree: ReactTestRenderer) =>
  tree.root.findByType("bar" as never).props["count"] as number | undefined;

const drawn = (run: (tree: ReactTestRenderer) => void) => {
  let tree!: ReactTestRenderer;
  resetTimedAnimations();
  act(() => {
    tree = create(createElement(SelectionLayer, { backdropId: "b" }, createElement(Player)));
  });
  try {
    run(tree);
  } finally {
    act(() => {
      store.endSelection();
      tree.unmount();
    });
    delete phone.waveReduced;
    delete phone.waveFocused;
  }
};

test("selection's chrome leaves with what was last checked, and comes back from where it is", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  drawn((tree) => {
    assert.deepEqual(shown(tree), ["player"]);
    assert.equal(timedAnimations(), 0, "what the screen first draws is simply there");
    act(start);
    assert.deepEqual(shown(tree), ["bar", "player"]);
    act(() => store.toggleInSelection("b"));
    act(() => t.mock.timers.tick(390));
    assert.deepEqual(shown(tree), ["bar"]);

    act(store.endSelection);
    assert.deepEqual(shown(tree), ["bar", "player"]);
    assert.equal(count(tree), 2);
    act(start);
    assert.equal(count(tree), 1, "a new selection on the way out shows its own");
    act(store.endSelection);
    act(() => t.mock.timers.tick(390));
    assert.deepEqual(shown(tree), ["player"]);
  });
});

test("one glass stands at the foot of the screen from the first frame to the last, never two", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  drawn((tree) => {
    const counts = [glasses(tree)];
    for (const step of [
      start,
      () => t.mock.timers.tick(390),
      store.endSelection,
      () => t.mock.timers.tick(390),
    ]) {
      act(() => void step());
      counts.push(glasses(tree));
    }
    assert.deepEqual(counts, [1, 1, 1, 1, 1]);
  });
});

test("with Remove animations, or on a covered screen, the controls trade places at once", () => {
  for (const still of [{ waveReduced: true }, { waveFocused: false }]) {
    Object.assign(phone, still);
    drawn((tree) => {
      act(start);
      assert.deepEqual(shown(tree), ["bar"]);
      act(store.endSelection);
      assert.deepEqual(shown(tree), ["player"]);
      assert.equal(timedAnimations(), 0);
    });
  }
});

test("a screen covered while the bar closes puts it away, and shows the player alone on Back", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  drawn((tree) => {
    const focus = (focused: boolean) =>
      act(() => {
        phone.waveFocused = focused;
        tree.update(createElement(SelectionLayer, { backdropId: "b" }, createElement(Player)));
      });
    act(start);
    act(() => t.mock.timers.tick(390));
    act(store.endSelection);
    act(() => t.mock.timers.tick(100));
    assert.deepEqual(shown(tree), ["bar", "player"]);
    focus(false);
    assert.deepEqual(shown(tree), ["player"]);
    act(() => t.mock.timers.tick(390));
    focus(true);
    assert.deepEqual(shown(tree), ["player"]);
  });
});

test("the bar's buttons rise one after another, all in place as the travel ends", () => {
  const parts = Array.from({ length: 8 }, (_, index) => buttonPart(index));
  for (const [index, [from, to]] of parts.entries()) {
    assert.ok(to <= 1 && from >= TRAVEL.header[0]);
    if (index > 0) assert.ok(from >= parts[index - 1]![0]);
  }
});
