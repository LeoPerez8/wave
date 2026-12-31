import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { installWhenFreeScheduler } from "../lib/backgroundWorkTurns.ts";
import {
  animationCounts,
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
installWhenFreeScheduler(() => () => {});

const phone = { reduced: false };
Object.assign(globalThis, { __sharedMotion: phone });
const [
  { MotionSwap, MotionTint },
  { MotionPresence },
  { MotionBar },
  { MotionHighlight },
  { useArrival },
  { cellTransition, rowTransition, tileTransition },
] = await loadWithStubs<
  [
    typeof import("./MotionSwap.tsx"),
    typeof import("./MotionPresence.tsx"),
    typeof import("./MotionBar.tsx"),
    typeof import("./MotionHighlight.tsx"),
    typeof import("./useArrival.ts"),
    typeof import("./rowTransition.ts"),
  ]
>(
  [
    "./MotionSwap.tsx",
    "./MotionPresence.tsx",
    "./MotionBar.tsx",
    "./MotionHighlight.tsx",
    "./useArrival.ts",
    "./rowTransition.ts",
  ].map((path) => import.meta.resolve(path)) as never,
  {
    ...nativeStubs(),
    "@/motion/motionDuration": import.meta.resolve("./motionDuration.ts"),
    "react-native-reanimated": stubModule(`
      export * from "${countingReanimated}";
      export { default } from "${countingReanimated}";
      export const useReducedMotion = () => globalThis.__sharedMotion.reduced;
    `),
  },
);

let tree!: ReactTestRenderer;
const draw = (element: ReactElement) =>
  act(() => {
    if (tree === undefined) tree = create(element);
    else tree.update(element);
  });
const words = () =>
  tree.root
    .findAll((node) => (node.type as unknown) === "text")
    .map((node) => node.props.children as string);
const text = (word: string) => createElement("text", null, word);

/** Runs [body] with fake timers and a fresh tree. */
const still = (body: (t: TestContext) => void) => (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  try {
    body(t);
  } finally {
    act(() => tree.unmount());
    tree = undefined as never;
  }
};
beforeEach(() => {
  phone.reduced = false;
  resetAnimationCounts();
  resetTimedAnimations();
});

const swap = (word: string, owner = "a") =>
  createElement(MotionSwap, { swapKey: word, owner }, text(word));

test(
  "a swap is free at rest, fades the old text off the new one and rests again",
  still((t) => {
    draw(swap("Pause"));
    assert.deepEqual(animationCounts(), { sharedValues: 0, animatedStyles: 0 });
    draw(swap("Resume"));
    assert.deepEqual(words(), ["Pause", "Resume"]);
    assert.equal(timedAnimations(), 1);
    const leaving = tree.root.findByProps({ importantForAccessibility: "no-hide-descendants" });
    assert.equal(leaving.props.pointerEvents, "none");
    act(() => t.mock.timers.tick(180));
    assert.deepEqual(words(), ["Resume"]);
  }),
);

test(
  "a recycled row's next song shows its text at once, even mid-swap",
  still(() => {
    draw(swap("One", "a"));
    draw(swap("Two", "b"));
    assert.deepEqual(words(), ["Two"]);
    draw(swap("Three", "b"));
    draw(swap("Four", "c"));
    assert.deepEqual(words(), ["Four"]);
    assert.equal(timedAnimations(), 1);
  }),
);

test(
  "Remove animations swaps at once and ends a swap under way",
  still(() => {
    draw(swap("One"));
    draw(swap("Two"));
    phone.reduced = true;
    draw(swap("Three"));
    assert.deepEqual(words(), ["Three"]);
    assert.equal(timedAnimations(), 1);
  }),
);

test(
  "a count under way fades once, then changes plainly under the fade",
  still((t) => {
    draw(swap("1 of 80"));
    draw(swap("2 of 80"));
    draw(swap("3 of 80"));
    assert.deepEqual(words(), ["1 of 80", "3 of 80"]);
    act(() => t.mock.timers.tick(180));
    draw(swap("4 of 80"));
    assert.deepEqual(words(), ["4 of 80"]);
    draw(swap("Done"));
    assert.deepEqual(words(), ["4 of 80", "Done"]);
  }),
);

test(
  "content traded for nothing fades out and leaves no box",
  still((t) => {
    draw(swap("See All"));
    draw(createElement(MotionSwap, { swapKey: undefined, owner: "a" }));
    assert.deepEqual(words(), ["See All"]);
    act(() => t.mock.timers.tick(180));
    assert.equal(tree.toJSON(), null);
  }),
);

test(
  "a ground fades by what its colour stands for, not with a new theme",
  still(() => {
    const ground = (color: string, swapKey: string) =>
      createElement(MotionTint, { color, swapKey, radius: 24 });
    draw(ground("#111111", "fill"));
    draw(ground("#222222", "fill"));
    assert.equal(tree.toJSON(), null);
    draw(ground("#00ffff", "accent"));
    assert.ok(JSON.stringify(tree.toJSON()).includes("#222222"));
  }),
);

const mark = (shown: boolean, owner = "a") =>
  createElement(
    MotionPresence,
    { shown, owner, space: 24, gap: 12 } as Parameters<typeof MotionPresence>[0],
    text("check"),
  );

test(
  "a mark is there on the first draw, and opens and closes its space when it changes",
  still((t) => {
    draw(mark(true));
    assert.deepEqual(animationCounts(), { sharedValues: 0, animatedStyles: 0 });
    draw(mark(false));
    assert.deepEqual(words(), ["check"], "it still draws on its way out");
    draw(mark(true));
    assert.equal(timedAnimations(), 2, "turned back, it goes on from where it is");
    assert.equal(animationCounts().sharedValues, 1);
    draw(mark(false));
    act(() => t.mock.timers.tick(180));
    assert.equal(tree.toJSON(), null);
  }),
);

test(
  "a recycled row and Remove animations show or hide a mark at once",
  still(() => {
    draw(mark(true));
    draw(mark(false, "b"));
    assert.equal(tree.toJSON(), null);
    phone.reduced = true;
    draw(mark(true, "b"));
    assert.deepEqual(words(), ["check"]);
    assert.equal(timedAnimations(), 0);
  }),
);

test(
  "a bar's ticks wait for the move under way, and a new run goes back at once",
  still((t) => {
    const bar = (fraction: number) => createElement(MotionBar, { fraction, height: 2 });
    draw(bar(0));
    draw(bar(0.1));
    draw(bar(0.2));
    draw(bar(0.3));
    assert.equal(timedAnimations(), 1);
    act(() => t.mock.timers.tick(240));
    assert.equal(timedAnimations(), 2);
    assert.ok(JSON.stringify(tree.toJSON()).includes("-70%"));
    draw(bar(0));
    assert.equal(timedAnimations(), 3);
    phone.reduced = true;
    draw(bar(0.5));
    assert.equal(timedAnimations(), 3);
    assert.ok(JSON.stringify(tree.toJSON()).includes("-50%"));
  }),
);

test(
  "a highlight runs once per change and never for a first draw or another row",
  still((t) => {
    const wash = (run: number, owner = "a") => createElement(MotionHighlight, { run, owner });
    draw(wash(1));
    assert.equal(tree.toJSON(), null);
    draw(wash(2));
    assert.notEqual(tree.toJSON(), null);
    act(() => t.mock.timers.tick(880));
    assert.equal(tree.toJSON(), null);
    draw(wash(3, "b"));
    assert.equal(tree.toJSON(), null);
    phone.reduced = true;
    draw(wash(4, "b"));
    assert.equal(tree.toJSON(), null);
  }),
);

test(
  "a picture arrives only for the owner already shown without one",
  still(() => {
    const seen: boolean[] = [];
    const Photo = ({ owner, present }: { owner?: string; present: boolean }) => {
      seen.push(useArrival(owner, present));
      return null;
    };
    const photo = (owner: string | undefined, present: boolean) => {
      draw(createElement(Photo, { ...(owner === undefined ? {} : { owner }), present }));
      return seen.at(-1);
    };
    assert.equal(photo("a", false), false);
    assert.equal(photo("a", true), true);
    assert.equal(photo("b", true), false);
    assert.equal(photo("c", false), false);
    assert.equal(photo("d", true), false);
    assert.equal(photo(undefined, false), false);
    assert.equal(photo(undefined, true), false);
  }),
);

test("a sideways row moves only the tiles on screen before and after", () => {
  const frame = {
    windowWidth: 400,
    windowHeight: 800,
    currentOriginX: 200,
    targetOriginX: 40,
    currentGlobalOriginX: 200,
    targetGlobalOriginX: 40,
    currentWidth: 150,
    targetWidth: 150,
    currentOriginY: 0,
    targetOriginY: 0,
    currentGlobalOriginY: 300,
    targetGlobalOriginY: 300,
    currentHeight: 200,
    targetHeight: 200,
  };
  const moves = (over: Partial<typeof frame>) =>
    Object.keys(tileTransition({ ...frame, ...over } as never).animations).length > 0;
  assert.equal(moves({}), true);
  assert.equal(moves({ targetOriginX: 200 }), false);
  assert.equal(moves({ currentGlobalOriginX: 400 }), false, "a cell parked past the edge");
  assert.equal(moves({ targetGlobalOriginX: -150 }), false);
  assert.equal(moves({ targetGlobalOriginY: 800 }), false, "a row under the fold");
  assert.deepEqual(rowTransition(frame as never).animations, {});
});

test("a tab slides from where its middle was, at its new width (#3310)", () => {
  const from = (frame: object) =>
    cellTransition(frame as never).initialValues as { originX?: number };
  // The third of four 80 dp tabs becomes the third of five of 64.
  assert.deepEqual(
    from({ currentOriginX: 160, currentWidth: 80, targetOriginX: 128, targetWidth: 64 }),
    { originX: 168 },
  );
  assert.deepEqual(
    from({ currentOriginX: 0, currentWidth: 80, targetOriginX: 0, targetWidth: 80 }),
    {},
  );
});
