import assert from "node:assert/strict";
import { test } from "node:test";
import { createContext, createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";
import { buttonPart, TRAVEL } from "./selectionTravel.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
const phone = globalThis as { waveReduced?: boolean; waveFocused?: boolean };
/** Whether the screens inside are the focused ones, where a test says so. */
const Focus = createContext<boolean | undefined>(undefined);
Object.assign(globalThis, { waveFocusContext: Focus });
const [{ SelectionLayer }, store, { ChromeGlass }, { HiddenWhileSelecting }] = await loadWithStubs<
  [
    typeof import("./SelectionLayer.tsx"),
    typeof import("./selection.ts"),
    typeof import("../chrome/ChromeGlass.tsx"),
    typeof import("./HiddenWhileSelecting.tsx"),
  ]
>(
  [
    import.meta.resolve("./SelectionLayer.tsx"),
    import.meta.resolve("./selection.ts"),
    import.meta.resolve("../chrome/ChromeGlass.tsx"),
    import.meta.resolve("./HiddenWhileSelecting.tsx"),
  ],
  {
    ...nativeStubs(),
    "react-native-reanimated": stubModule(`
    export * from "${countingReanimated}";
    export { default } from "${countingReanimated}";
    export const useReducedMotion = () => globalThis.waveReduced === true;
    export const Easing = { linear: value => value };
  `),
    "expo-router": stubModule(`
    import { useContext } from ${react};
    export const useIsFocused = () =>
      useContext(globalThis.waveFocusContext) ?? globalThis.waveFocused !== false;
  `),
    "@/glass/Glass": stubModule(`
    import { createElement } from ${react};
    export const Glass = () => createElement("glass");
  `),
    "@/selection/selectionTravel": import.meta.resolve("./selectionTravel.ts"),
    "@/selection/selection": import.meta.resolve("./selection.ts"),
    // The chrome as far as what it reads: the count, while selecting and on the way out.
    "@/selection/SelectionChrome": stubModule(`
    import { createElement } from ${react};
    import { useSelectionSummary } from ${JSON.stringify(import.meta.resolve("./selection.ts"))};
    export const SelectionChrome = () => createElement("bar", { count: useSelectionSummary()?.count });
  `),
  },
);

/** The UI thread has drawn the latest travel to its end. */
const travelEnds = () =>
  (globalThis as { __waveTimingDone?: (finished: boolean) => void }).__waveTimingDone?.(true);

const songs = {};
const start = () =>
  store.startSelection(
    songs,
    { items: () => ["a", "b"], keyOf: (key: string) => key, target: () => null },
    "a",
  );
/** The controls as far as their glass: the lowest pill's, and one that stands above it. */
const Player = () =>
  createElement(
    "player",
    null,
    createElement(ChromeGlass, { backdropId: "b", cornerRadius: 1, lowest: true }),
    createElement(ChromeGlass, { backdropId: "b", cornerRadius: 1, lowest: false }),
  );
const glasses = (tree: ReactTestRenderer) =>
  tree.root.findAll(({ type }) => (type as unknown) === "bar").length +
  tree.root
    .findAll(({ type, props }) => type === ChromeGlass && props["lowest"] === true)
    .filter((glass) => glass.findAll(({ props }) => props["style"]?.opacity === 0).length === 0)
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
    act(() => store.toggleInSelection(songs, "b"));
    act(travelEnds);
    assert.deepEqual(shown(tree), ["bar"]);

    act(store.endSelection);
    assert.deepEqual(shown(tree), ["bar", "player"]);
    assert.equal(count(tree), 2);
    act(start);
    assert.equal(count(tree), 1, "a new selection on the way out shows its own");
    act(store.endSelection);
    act(travelEnds);
    assert.deepEqual(shown(tree), ["player"]);
  });
});

test("the selection's chrome stands until the UI thread has drawn it out, however late", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  drawn((tree) => {
    act(start);
    act(travelEnds);
    act(store.endSelection);
    act(() => t.mock.timers.tick(5000));
    assert.deepEqual(shown(tree), ["bar", "player"]);
    act(travelEnds);
    assert.deepEqual(shown(tree), ["player"]);
  });
});

test("one glass stands at the foot of the screen from the first frame to the last, never two", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  drawn((tree) => {
    const counts = [glasses(tree)];
    for (const step of [start, travelEnds, store.endSelection, travelEnds]) {
      act(() => void step());
      counts.push(glasses(tree));
    }
    assert.deepEqual(counts, [1, 1, 1, 1, 1]);
  });
});

test("only the lowest pill's glass stands down: one above the bar keeps its own", () => {
  drawn((tree) => {
    act(start);
    const hidden = tree.root
      .findAllByType(ChromeGlass)
      .map((glass) => glass.findAll(({ props }) => props["style"]?.opacity === 0).length > 0);
    assert.deepEqual(hidden, [true, false]);
  });
});

test("the heading keeps its count on the way out with the tabs' own layer covered below", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let tree!: ReactTestRenderer;
  const layer = (focused: boolean) =>
    createElement(
      Focus,
      { value: focused, key: String(focused) },
      createElement(SelectionLayer, { backdropId: "b" }, createElement(Player)),
    );
  act(() => {
    tree = create([layer(false), layer(true)] as never);
  });
  act(start);
  act(travelEnds);
  act(store.endSelection);
  assert.equal(count(tree), 1);
  act(travelEnds);
  act(() => tree.unmount());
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
    act(travelEnds);
    act(store.endSelection);
    act(() => t.mock.timers.tick(100));
    assert.deepEqual(shown(tree), ["bar", "player"]);
    focus(false);
    assert.deepEqual(shown(tree), ["player"]);
    act(travelEnds);
    focus(true);
    assert.deepEqual(shown(tree), ["player"]);
  });
});

test("a screen's title is gone before the heading shows, and moves with it", () => {
  assert.ok(TRAVEL.title[1] <= TRAVEL.header[0]);
  let tree!: ReactTestRenderer;
  resetTimedAnimations();
  act(() => {
    tree = create(createElement(HiddenWhileSelecting, null, "Songs"));
  });
  assert.equal(timedAnimations(), 0);
  act(start);
  assert.equal(timedAnimations(), 1);
  act(store.endSelection);
  assert.equal(timedAnimations(), 2);
  act(() => tree.unmount());
});

test("the bar's buttons rise one after another, all in place as the travel ends", () => {
  const parts = Array.from({ length: 8 }, (_, index) => buttonPart(index));
  for (const [index, [from, to]] of parts.entries()) {
    assert.ok(to <= 1 && from >= TRAVEL.header[0]);
    assert.ok(from >= TRAVEL.navigation[1], "no button shows over what the mini player still says");
    if (index > 0) assert.ok(from >= parts[index - 1]![0]);
  }
});
