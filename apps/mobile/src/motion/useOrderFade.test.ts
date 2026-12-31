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
    "./MotionSlot": stubModule(
      `export const leaveContent = () => ({ initialValues: { opacity: 1 }, animations: { opacity: 0 } });`,
    ),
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
      export const withDelay = (delay, then) => ({ delay, ...then });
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
const play = (share: number) => act(async () => clock.play(share));
const unseen = () => now.inSight.order > now.inSight.seen.get();
const frame = {} as Parameters<typeof now.leave>[0];
const moving = () => [now.enter(), now.leave(frame)].map((it) => "opacity" in it.animations);

beforeEach(async () => {
  ui.length = 0;
  await act(async () => tree?.unmount());
  tree = undefined;
});

test("the old rows leave and the new ones come in the change that swaps them", async () => {
  await show("abc", 0);
  assert.deepEqual(moving(), [false, false], "rows that scroll in are simply there");
  await show("cab", 1);
  assert.deepEqual([now.rows, now.listKey("a")], ["abc", "a"], "whole until the phone is ready");
  await uiThread();
  assert.deepEqual([now.rows, now.listKey("a")], ["cab", "a~"], "another row to the list");
  assert.deepEqual(moving(), [true, true]);
  assert.deepEqual(now.enter().animations, { opacity: { delay: 120, to: 1, duration: 180 } });
  await play(1);
  assert.deepEqual(moving(), [false, false]);
  await show("bca", 2);
  await uiThread();
  assert.equal(now.listKey("a"), "a", "two keys a row, however often it changes");
});

test("a reorder before another's rows have changed shows the last order, once", async () => {
  await show("abc", 0);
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
  now.enter();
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
  assert.equal(unseen(), false);
});

test("any other change shows at once, and so does a reorder out of sight or with less motion", async () => {
  await show("abc", 0);
  await show("bc", 0);
  assert.equal(now.rows, "bc");
  await show("cb", 1, { moves: false });
  assert.equal(now.rows, "cb");
  assert.deepEqual(moving(), [false, false]);
  await show("bc", 2);
  await show("bc", 2, { moves: false });
  assert.equal(now.rows, "bc");
});

test("the old rows stay where they stood as the list scrolls under them", async () => {
  const jump = { get: () => -500 } as Options["jump"];
  await show("abc", 0, { moves: true, jump });
  await show("cab", 1, { moves: true, jump });
  await uiThread();
  assert.deepEqual(now.leave(frame).initialValues, {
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
