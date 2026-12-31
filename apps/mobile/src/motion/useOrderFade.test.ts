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
/** Plays the rows' clock to a share of its way, from 0 to 1. */
const clock = { play: (_share: number) => {} };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __ui: ui, __clock: clock });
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
          globalThis.__clock.play = share => {
            value = share;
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
/** Plays the rows' clock, to its end with the moment each row's own takes to end. */
const play = async (share: number) => {
  await act(async () => clock.play(share));
  if (share === 1) await act(() => new Promise((done) => setTimeout(done, 60)));
};
const unseen = () => now.inSight.order > now.inSight.seen.get();
/** What the rows on screen leave by, taken before the change that sends them away. */
let leaving: () => ReturnType<typeof now.leave>;
const turn = async (order: string, count: number, options?: Options) => {
  leaving = now.leave;
  await show(order, count, options);
  await uiThread();
};
const moving = () => [now.enter(), leaving()].map((it) => "opacity" in it.animations);

beforeEach(async () => {
  ui.length = 0;
  await act(async () => tree?.unmount());
  tree = undefined;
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
  assert.deepEqual(now.enter().animations, { opacity: { to: 1, duration: 180 } });
  await play(1);
  assert.deepEqual(moving(), [false, false]);
  await show("bca", 2);
  await uiThread();
  assert.equal(now.listKey("a"), "a", "two keys a row, however often it changes");
});

test("a reorder before another's rows have changed shows the last order, once", async () => {
  await show("abc", 0);
  leaving = now.leave;
  await show("cab", 1);
  await show("bca", 2);
  assert.equal(now.rows, "abc");
  await uiThread();
  assert.deepEqual([now.rows, now.orders], ["bca", 2]);
  assert.deepEqual(moving(), [true, true]);
  await play(1);
  assert.deepEqual(moving(), [false, false]);
});

test("the new rows are unseen from the change that brings them until they have come in", async () => {
  await show("abc", 0);
  assert.equal(unseen(), false);
  await show("cab", 1);
  assert.equal(unseen(), false, "the old rows are still the list's");
  await uiThread();
  assert.equal(unseen(), true);
  now.enter();
  await play(0.5);
  assert.equal(unseen(), true);
  assert.deepEqual(now.enter(), {
    initialValues: { opacity: 0.5 },
    animations: { opacity: { to: 1, duration: 90 } },
  });
  // Another order takes its place on the way: the first one's end shows nothing of it.
  const first = clock.play;
  await show("bca", 2);
  await uiThread();
  await act(async () => first(1));
  assert.equal(unseen(), true);
  now.enter();
  await play(1);
  assert.equal(unseen(), false);
});

test("rows that Android never draws still take touches again", async (t) => {
  await show("abc", 0);
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await show("cab", 1);
  await uiThread();
  assert.equal(unseen(), true);
  await act(async () => t.mock.timers.tick(1000));
  await uiThread();
  assert.equal(unseen(), false);
});

test("the rows fade from one order to the other at one pace, so the list never stands empty", async () => {
  await show("abc", 0);
  await turn("cab", 1);
  assert.deepEqual(now.enter(), {
    initialValues: { opacity: 0 },
    animations: { opacity: { to: 1, duration: 180 } },
  });
  assert.deepEqual(leaving(), {
    initialValues: { opacity: 1 },
    animations: { opacity: { to: 0, duration: 180 } },
  });
});

test("rows sent away before they have come in leave from what they show", async () => {
  await show("abc", 0);
  await turn("cab", 1);
  now.enter();
  assert.deepEqual(now.leave().initialValues, { opacity: 0 }, "a song removed as it comes in");
  await play(0.25);
  await turn("bca", 2);
  assert.deepEqual(now.enter().initialValues, { opacity: 0 });
  assert.deepEqual(leaving().initialValues, { opacity: 0.25 });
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

test("the old rows stay where they stood as the list scrolls under them", async () => {
  const jump = { get: () => -500 } as Options["jump"];
  await show("abc", 0, { moves: true, jump });
  await turn("cab", 1, { moves: true, jump });
  assert.deepEqual(leaving().initialValues, {
    opacity: 1,
    transform: [{ translateY: -500 }],
  });
});

test("the row a list keeps in its place is the same row in the next order", async () => {
  const options = { moves: true, stays: () => "b" };
  await show("abc", 0, options);
  await show("cab", 1, options);
  await uiThread();
  assert.deepEqual(["a", "b", "c"].map(now.listKey), ["a~", "b", "c~"]);
  await play(1);
  await show("bca", 2, { moves: true, stays: () => "a" });
  await uiThread();
  assert.deepEqual(["a", "b", "c"].map(now.listKey), ["a~", "b", "c"]);
});
