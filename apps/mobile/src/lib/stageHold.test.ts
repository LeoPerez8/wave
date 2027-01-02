import assert from "node:assert/strict";
import { test } from "node:test";

import { createFingerDown } from "./fingerDown.ts";
import { createStageHold, STAGE_REST_MS } from "./stageHold.ts";

const harness = () => {
  let now = 0;
  let timers: { at: number; run: () => void }[] = [];
  const schedule = (ms: number, run: () => void) => {
    const timer = { at: now + ms, run };
    timers.push(timer);
    return () => {
      timers = timers.filter((other) => other !== timer);
    };
  };
  const finger = createFingerDown({ takeoverMs: 3000, schedule });
  const hold = createStageHold({ finger, now: () => now, schedule });
  let told = 0;
  const stop = hold.subscribe(() => told++);
  const scroll = (y: number, content = 4000) =>
    hold.onScroll({
      nativeEvent: {
        contentOffset: { y },
        contentSize: { height: content },
        layoutMeasurement: { height: 800 },
      },
    });
  const elapse = (ms: number) => {
    now += ms;
    for (const timer of timers.filter(({ at }) => at <= now)) {
      timers = timers.filter((other) => other !== timer);
      timer.run();
    }
  };
  return { finger, hold, stop, scroll, elapse, told: () => told, timers: () => timers.length };
};

/** A section 2000 dp down the sections, the screen at the top: far below it. */
const FAR = { place: 2000, reserved: 2000, viewport: 800 };

test("nothing waits while Home is untouched, and a far section waits for the finger to lift", () => {
  const { finger, hold, told } = harness();
  assert.equal(hold.holds(FAR), false);
  finger.started();
  assert.equal(hold.holds(FAR), true);
  finger.ended();
  assert.equal(hold.holds(FAR), false);
  assert.equal(told(), 2);
});

test("a section near the screen never waits, before a scroll or as one reaches it", () => {
  const { finger, hold, scroll } = harness();
  finger.started();
  assert.equal(hold.holds({ place: 900, reserved: 3000, viewport: 800 }), false);
  scroll(0);
  assert.equal(hold.holds(FAR), true);
  // The screen's foot is at 1700 and the reserved room starts at 4000 - 2000.
  scroll(900);
  assert.equal(hold.holds(FAR), false);
});

test("a scroll holds until its events stop, without an end of momentum to hear", () => {
  const { hold, scroll, elapse, told } = harness();
  scroll(10);
  elapse(STAGE_REST_MS - 1);
  scroll(20);
  elapse(STAGE_REST_MS - 1);
  assert.equal(hold.holds(FAR), true, "the last event is more recent than the rest");
  const before = told();
  elapse(1);
  assert.equal(hold.holds(FAR), false);
  assert.equal(told(), before + 1);
});

test("a touch a scroll took over, whose lift goes unheard, stops holding by itself", () => {
  const { finger, hold, elapse, told } = harness();
  finger.started();
  finger.takenOver();
  assert.equal(hold.holds(FAR), true);
  const before = told();
  elapse(3000);
  assert.equal(hold.holds(FAR), false);
  assert.equal(told(), before + 1);
});

test("once the page is whole, a scroll arms no timer and tells no one", () => {
  const { stop, scroll, timers, told } = harness();
  stop();
  scroll(10);
  assert.equal(timers(), 0);
  assert.equal(told(), 0);
});
