import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// Shuffling 2,600 songs left the list empty for as long as the new rows took to draw: the old ones
// had faded out first (#3358). They now leave in the change that brings the new ones.

/** What waits for the UI thread. */
const ui: (() => void)[] = [];
/** What waits for the next frame, on either thread. */
const frames: (() => void)[] = [];
/** Plays the animation started last to a share of its way, from 0 to 1. */
const clock = { play: (_share: number) => {} };
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  __ui: ui,
  __clock: clock,
  requestAnimationFrame: (run: () => void) => frames.push(run),
});
const [{ useOrderFade }] = await loadWithStubs<[typeof import("./useOrderFade.ts")]>(
  [import.meta.resolve("./useOrderFade.ts")],
  {
    ...flightStubs,
    "react-native-reanimated": stubModule(`
      import { useState } from ${JSON.stringify(import.meta.resolve("react"))};
      export const useSharedValue = first => useState(() => {
        let value = first;
        const set = next => {
          if (typeof next !== "object") return void (value = next);
          const from = value;
          globalThis.__clock.play = share => {
            value = from + (next.to - from) * share;
            if (share === 1) next.done()(true);
          };
        };
        return { get: () => value, set };
      })[0];
      export const withTiming = (to, { duration }, done) =>
        ({ to, duration, ...(done && { done: () => done }) });
    `),
    "react-native-worklets": stubModule(`
      export const scheduleOnUI = run => void globalThis.__ui.push(run);
      export const scheduleOnRN = (run, ...args) => run(...args);
    `),
  },
);

type Options = Parameters<typeof useOrderFade>[2];
let now: ReturnType<typeof useOrderFade<string>>;
function List({ order, count, options }: { order: string; count: number; options: Options }) {
  const shown = useOrderFade(order, count, options);
  useLayoutEffect(() => {
    now = shown;
  });
  return null;
}
let tree: ReactTestRenderer | undefined;
const show = (order: string, count: number, options: Options = { moves: true }) =>
  act(async () => {
    const list = createElement(List, { order, count, options });
    if (tree) tree.update(list);
    else tree = create(list);
  });
const uiThread = () => act(async () => ui.splice(0).forEach((run) => run()));
/** Runs [count] frames: what waited for one, then the UI thread's work. */
const frame = async (count = 1) => {
  for (let at = 0; at < count; at++) {
    await act(async () => frames.splice(0).forEach((run) => run()));
    await uiThread();
  }
};
/** Until the new rows are mounted and drawn, and their fade begins. */
const DRAWN = 3;
/** Plays the fade under way, to its end with the moment each row's own takes to end. */
const play = async (share: number) => {
  await act(async () => clock.play(share));
  if (share === 1) await act(() => new Promise((done) => setTimeout(done, 60)));
  await uiThread();
};
const unseen = () => now.inSight.order > now.inSight.seen.get();
/** What the rows on screen leave by, taken before the change that sends them away. */
let leaving: () => ReturnType<typeof now.leave>;
const turn = async (order: string, count: number, options?: Options) => {
  leaving = now.leave;
  await show(order, count, options);
  await uiThread();
};
type Row = { current: number; onFrame: (row: Row) => boolean };
/** A row's own opacity as the phone runs it: [step] draws a frame. */
const run = (animation: ReturnType<typeof now.leave>) => {
  const row = animation.animations["opacity"] as unknown as Row;
  return () => {
    row.onFrame(row);
    return row.current;
  };
};
const moving = () => [now.enter(), leaving()].map((it) => "opacity" in it.animations);
/** A list [at.jump] from where it goes, and how often its hold was taken and given back. */
const far = (jump = -500) => {
  const at = { jump, taken: 0, given: 0 };
  const options: Options = {
    moves: true,
    jump: { get: () => at.jump } as Options["jump"],
    hold: { take: () => void at.taken++, give: () => void at.given++ },
  };
  return { at, options };
};

beforeEach(async () => {
  await act(async () => tree?.unmount());
  tree = undefined;
  ui.length = frames.length = 0;
  clock.play = () => {};
});

test("the old rows leave and the new ones come in the change that swaps them", async () => {
  await show("abc", 0);
  leaving = now.leave;
  assert.deepEqual(moving(), [false, false], "rows that scroll in are simply there");
  await show("cab", 1);
  assert.deepEqual([now.rows, now.listKey("a")], ["abc", "a"], "whole until the phone is ready");
  await uiThread();
  assert.deepEqual([now.rows, now.listKey("a")], ["cab", "a~"], "another row to the list");
  assert.deepEqual(moving(), [true, true]);
  await frame(DRAWN);
  await play(1);
  assert.deepEqual(moving(), [false, false]);
  await show("bca", 2);
  await uiThread();
  assert.equal(now.listKey("a"), "a", "two keys a row, however often it changes");
});

test("both orders fade on one clock, which waits for the new rows to be drawn", async () => {
  await show("abc", 0);
  await turn("cab", 1);
  assert.equal(now.enter().initialValues["opacity"], 0);
  assert.equal(leaving().initialValues["opacity"], 1);
  const comes = run(now.enter());
  const goes = run(leaving());
  assert.deepEqual([comes(), goes()], [0, 1]);
  // However long the phone takes to mount them, the old ones stand whole and the new unseen.
  for (let at = 1; at < DRAWN; at++) {
    await frame();
    await play(1);
    assert.deepEqual([comes(), goes()], [0, 1], `frame ${at}`);
  }
  await frame();
  for (const share of [0.25, 0.5, 0.9]) {
    await play(share);
    assert.equal(comes() + goes(), 1, `at ${share}`);
    // One that mounts after the others comes in from where they are.
    assert.equal(now.enter().initialValues["opacity"], share);
  }
  await play(1);
  assert.deepEqual([comes(), goes()], [1, 0]);
  await turn("bca", 2);
  assert.deepEqual([comes(), goes()], [1, 0], "the next turn's clock moves none of them");
});

test("a reorder before another's rows have changed shows the last order, once", async () => {
  await show("abc", 0);
  leaving = now.leave;
  await show("cab", 1);
  await show("bca", 2);
  assert.equal(now.rows, "abc");
  await uiThread();
  await uiThread();
  assert.deepEqual([now.rows, now.orders], ["bca", 2]);
  assert.deepEqual(moving(), [true, true]);
  await frame(DRAWN);
  await play(1);
  assert.deepEqual(moving(), [false, false]);
});

test("a reorder during another's fade waits for its end", async () => {
  await show("abc", 0);
  await turn("cab", 1);
  await frame(DRAWN);
  await play(0.5);
  await turn("bca", 2);
  assert.equal(now.rows, "cab");
  await play(1);
  await uiThread();
  assert.equal(now.rows, "bca");
  assert.equal(unseen(), true);
  await frame(DRAWN);
  await play(1);
  assert.equal(unseen(), false);
});

test("the new rows are unseen from the change that brings them until they have come in", async () => {
  await show("abc", 0);
  assert.equal(unseen(), false);
  await show("cab", 1);
  assert.equal(unseen(), false, "the old rows are still the list's");
  await uiThread();
  assert.equal(unseen(), true);
  await frame(DRAWN);
  await play(0.5);
  assert.equal(unseen(), true);
  await play(1);
  assert.equal(unseen(), false);
});

test("a list that has to scroll fades as one view, and swaps and scrolls unseen", async () => {
  const { at, options } = far();
  await show("abc", 0, options);
  await turn("cab", 1, options);
  assert.equal(at.taken, 1);
  await play(0.5);
  assert.deepEqual([now.rows, now.whole.get()], ["abc", 0.5]);
  await play(1);
  assert.deepEqual([now.rows, now.whole.get()], ["cab", 0]);
  assert.deepEqual(moving(), [false, false], "no row fades of its own");
  assert.equal(unseen(), false, "the view alone hides them");
  // Android has yet to scroll: nothing shows, however many frames it takes.
  await frame(10);
  await play(1);
  assert.equal(now.whole.get(), 0);
  at.jump = 0;
  await frame();
  await play(0.5);
  assert.deepEqual([now.whole.get(), at.given], [0.5, 0]);
  await play(1);
  assert.deepEqual([now.whole.get(), at.given], [1, 1]);
});

test("an order that comes as the list fades out is the one it comes back with", async () => {
  const { at, options } = far();
  await show("abc", 0, options);
  await turn("cab", 1, options);
  await turn("bca", 2, options);
  await play(1);
  assert.deepEqual([now.rows, now.whole.get()], ["abc", 0], "never back with the old rows");
  await play(1);
  assert.equal(now.rows, "bca");
  at.jump = 0;
  await frame(DRAWN);
  await play(1);
  assert.deepEqual([now.whole.get(), at.given], [1, 1]);
});

test("a list whose scroll Android never tells of shows again", async () => {
  const { at, options } = far();
  await show("abc", 0, options);
  await turn("cab", 1, options);
  await play(1);
  await frame(40);
  await play(1);
  assert.deepEqual([now.whole.get(), at.given], [1, 1]);
});

test("rows that the phone never fades show and take touches again", async (t) => {
  const { at, options } = far(0);
  await show("abc", 0, options);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await turn("cab", 1, options);
  assert.equal(unseen(), true);
  await act(async () => t.mock.timers.tick(2000));
  await uiThread();
  assert.deepEqual([unseen(), at.given], [false, 1]);
  assert.deepEqual(moving(), [false, false]);
});

test("a list put out of sight as it turns is whole, and free, at once", async () => {
  for (const swapped of [false, true]) {
    const { at, options } = far();
    await show("abc", 0, options);
    await turn("cab", 1, options);
    await play(swapped ? 1 : 0.5);
    await show("cab", 1, { ...options, moves: false });
    await uiThread();
    assert.deepEqual([now.rows, now.whole.get(), at.given], ["cab", 1, 1]);
    await act(async () => tree?.unmount());
    tree = undefined;
  }
});

test("a song removed as it comes in leaves from what it shows", async () => {
  await show("abc", 0);
  await turn("cab", 1);
  await frame(DRAWN);
  await play(0.25);
  assert.deepEqual(now.leave(), {
    initialValues: { opacity: 0.25 },
    animations: { opacity: { to: 0, duration: 180 } },
  });
});

test("any other change shows at once, and so does a reorder out of sight or with less motion", async () => {
  await show("abc", 0);
  await show("bc", 0);
  assert.equal(now.rows, "bc");
  await turn("cb", 1, { moves: false });
  assert.equal(now.rows, "cb");
  assert.deepEqual(moving(), [false, false]);
  await show("bc", 2);
  await show("bc", 2, { moves: false });
  assert.equal(now.rows, "bc");
});

test("the row a list keeps in its place is the same row in the next order", async () => {
  const options = { moves: true, stays: () => "b" };
  await show("abc", 0, options);
  await show("cab", 1, options);
  await uiThread();
  assert.deepEqual(["a", "b", "c"].map(now.listKey), ["a~", "b", "c~"]);
  await frame(DRAWN);
  await play(1);
  await show("bca", 2, { moves: true, stays: () => "a" });
  await uiThread();
  assert.deepEqual(["a", "b", "c"].map(now.listKey), ["a~", "b", "c"]);
});
