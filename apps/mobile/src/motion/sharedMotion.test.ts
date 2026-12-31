import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";
import { createElement, useEffect, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { installWhenFreeScheduler } from "../lib/backgroundWorkTurns.ts";
import {
  animationCounts,
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  resetTimedAnimations,
  shownAt,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
installWhenFreeScheduler(() => () => {});

const phone = { reduced: false, now: 0 };
Object.assign(globalThis, { __sharedMotion: phone });
const [
  { MotionSwap, MotionTint },
  { MotionPresence },
  { MotionBar },
  { MotionHighlight },
  { useArrival },
  { Crossfade, FadesUnderNext },
  { cellTransition, rowTransition, tileTransition },
] = await loadWithStubs<
  [
    typeof import("./MotionSwap.tsx"),
    typeof import("./MotionPresence.tsx"),
    typeof import("./MotionBar.tsx"),
    typeof import("./MotionHighlight.tsx"),
    typeof import("./useArrival.ts"),
    typeof import("./Crossfade.tsx"),
    typeof import("./rowTransition.ts"),
  ]
>(
  [
    "./MotionSwap.tsx",
    "./MotionPresence.tsx",
    "./MotionBar.tsx",
    "./MotionHighlight.tsx",
    "./useArrival.ts",
    "./Crossfade.tsx",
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
  phone.now = 0;
  t.mock.method(performance, "now", () => phone.now);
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

/** How much shows of each word drawn, [part] of the way into the swap that mounted last. */
const shown = (part: number): [string, number][] =>
  tree.root
    .findAll((node) => (node.type as unknown) === "text")
    .map((node) => {
      let opacity = 1;
      for (let at = node.parent; at !== null; at = at.parent)
        if ((at.type as unknown) === "view") opacity *= shownAt(at.props, part);
      return [node.props.children as string, opacity];
    });
const STEPS = Array.from({ length: 21 }, (_, at) => at / 20);

let mounts: string[] = [];
function Counted({ word }: { word: string }) {
  useEffect(() => {
    mounts.push(word);
  }, [word]);
  return text(word);
}

test(
  "a swap is free at rest, fades the old text off the new one and rests again",
  still((t) => {
    draw(swap("Pause"));
    assert.deepEqual(animationCounts(), { sharedValues: 0, animatedStyles: 0 });
    draw(swap("Resume"));
    assert.deepEqual(words(), ["Pause", "Resume"]);
    assert.deepEqual(animationCounts(), { sharedValues: 0, animatedStyles: 0 });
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
    assert.deepEqual(shown(0), [["Four", 1]]);
  }),
);

test(
  "Remove animations swaps at once and ends a swap under way",
  still(() => {
    draw(swap("One"));
    draw(swap("Two"));
    phone.reduced = true;
    draw(swap("Three"));
    assert.deepEqual(shown(0), [["Three", 1]]);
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
    phone.now = 180;
    draw(swap("4 of 80"));
    assert.deepEqual(words(), ["4 of 80"]);
    draw(swap("Done"));
    assert.deepEqual(words(), ["4 of 80", "Done"]);
  }),
);

test(
  "new words are never on screen before their fade, nor read over the old ones (#3358)",
  still(() => {
    draw(swap("Pause"));
    draw(swap("Resume"));
    assert.deepEqual(shown(0), [
      ["Pause", 1],
      ["Resume", 0],
    ]);
    assert.deepEqual(shown(1), [
      ["Pause", 0],
      ["Resume", 1],
    ]);
    for (const part of STEPS) {
      const [[, before], [, after]] = shown(part) as [[string, number], [string, number]];
      assert.ok(Math.min(before, after) <= 0.12, `both read at ${part}`);
      assert.ok(Math.max(before, after) >= 0.07, `neither shows at ${part}`);
    }
  }),
);

test(
  "the same words in another ink, or a glyph with the last one's outline, always show whole",
  still((t) => {
    const ink = (swapKey: string, blend?: "uncovers") =>
      createElement(MotionSwap, { swapKey, shape: "Play", blend }, text(swapKey));
    const whole = (part: number) => Math.max(...shown(part).map(([, opacity]) => opacity)) === 1;
    draw(ink("teal"));
    draw(ink("grey"));
    assert.deepEqual(words(), ["teal", "grey"], "the new one goes over the old");
    assert.ok(STEPS.every(whole));
    act(() => t.mock.timers.tick(180));
    phone.now = 1000;
    draw(ink("empty", "uncovers"));
    assert.deepEqual(words(), ["empty", "grey"], "the old one goes off the new");
    assert.ok(STEPS.every(whole));
    assert.equal(shown(1)[1]![1], 0);
  }),
);

test(
  "content mounts once through a swap and stays as it lands; an interrupted one goes on from there",
  still((t) => {
    mounts = [];
    const counted = (word: string) =>
      createElement(MotionSwap, { swapKey: word }, createElement(Counted, { word }));
    draw(counted("One"));
    draw(counted("Two"));
    act(() => t.mock.timers.tick(180));
    phone.now = 180;
    draw(counted("Two"));
    assert.equal(mounts.filter((word) => word === "Two").length, 1);
    draw(counted("Three"));
    phone.now = 180 + 90;
    const halfway = shown(0.5);
    draw(counted("Four"));
    assert.deepEqual(
      shown(0).filter(([, opacity]) => opacity > 0),
      halfway.filter(([, opacity]) => opacity > 0),
    );
    assert.equal(mounts.filter((word) => word === "Four").length, 1);
  }),
);

test(
  "a button's old label holds its box until the box eases to the new one's width",
  still((t) => {
    const label = (word: string) =>
      createElement(MotionSwap, { swapKey: word, hug: true }, text(word));
    // The box and the old label are 40 wide, the new one 90; mocks are asked for in tree order.
    const widths = [40, 90, 40];
    act(() => {
      tree = create(label("Pause"), {
        createNodeMock: () => ({ offsetWidth: widths.shift() }) as object,
      });
    });
    resetTimedAnimations();
    draw(label("Resume"));
    const [box, old, next] = tree.root
      .findAll((node) => (node.type as unknown) === "view")
      .map((node) => Object.assign({}, ...[node.props.style].flat(9)) as Record<string, unknown>);
    assert.equal(old!.position, undefined, "the old label is what the box wraps");
    assert.equal(next!.position, "absolute");
    assert.equal(box!.width, 90, "on its way there");
    assert.equal(timedAnimations(), 3, "two fades and the width");
    act(() => t.mock.timers.tick(180));
    const landed = tree.root.findAll((node) => (node.type as unknown) === "view");
    assert.equal(landed.length, 2);
    assert.equal(landed[0]!.props.style.at(-1).width, "auto");
  }),
);

test(
  "a picture holds whole under the next one, on the view it was drawn in, and its words go (#3358)",
  still((t) => {
    mounts = [];
    const picture = (word: string | null) =>
      createElement(
        Crossfade,
        { swapKey: word ?? "none", opaque: true } as Parameters<typeof Crossfade>[0],
        word && createElement(FadesUnderNext, null, createElement(Counted, { word })),
      );
    draw(picture("A"));
    draw(picture("B"));
    draw(picture("C"));
    assert.deepEqual(words(), ["A", "B", "C"], "the newest is on top");
    const names = () =>
      tree.root
        .findAll((node) => (node.type as unknown) === "view")
        .map((node) => ([node.props.style].flat(9) as { animationName?: object }[]).find(Boolean))
        .filter((style) => style?.animationName !== undefined).length;
    assert.equal(names(), 3, "the words take turns");
    assert.deepEqual(mounts, ["A", "B", "C"], "none loads again");
    act(() => t.mock.timers.tick(300));
    assert.deepEqual(words(), ["C"]);
    draw(picture(null));
    assert.deepEqual(words(), ["C"], "with nothing after it, it fades out");
    act(() => t.mock.timers.tick(300));
    assert.deepEqual(words(), []);
    assert.deepEqual(mounts, ["A", "B", "C"]);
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
