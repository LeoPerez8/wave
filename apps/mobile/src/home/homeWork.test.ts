import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import * as Effect from "effect/Effect";
import { HOME_WORK_QUIET } from "@wave/core";
import { runTestPromise } from "../lib/steppedTesting.ts";
import type { ScreenSight } from "@wave/client/sight";

import { sightAfterFrame } from "../lib/sight.ts";
import { pacedSteps } from "../lib/stepped.ts";
import { createHomeWork } from "./homeWork.ts";

/** A screen's sight the test moves in and out. */
const sightOf = (visible: boolean) => {
  const listeners = new Set<(visible: boolean) => void>();
  const sight: ScreenSight = {
    visible: () => visible,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return {
    sight,
    set: (next: boolean) => {
      visible = next;
      for (const listener of listeners) listener(next);
    },
  };
};

/** Steps that count themselves, one slice each. */
const counted = function* (count: { steps: number }, total: number) {
  for (let i = 0; i < total; i++) {
    count.steps++;
    yield;
  }
  return "done";
};

test("Home's work takes its turns while Home is in sight", async () => {
  const work = createHomeWork();
  const home = sightOf(true);
  work.follow(home.sight);
  assert.equal(await runTestPromise(Effect.as(work.turn, "ran")), "ran");
});

test("nothing runs before Home is first shown", async () => {
  const work = createHomeWork();
  let ran = false;
  void runTestPromise(work.turn).then(() => (ran = true));
  await setImmediate();
  assert.equal(ran, false);
  const home = sightOf(true);
  work.follow(home.sight);
  await setImmediate();
  assert.equal(ran, true);
});

test("leaving Home stops a build after the slice that was running; coming back resumes it", async () => {
  const work = createHomeWork();
  const home = sightOf(true);
  work.follow(home.sight);
  const count = { steps: 0 };
  const between = Effect.andThen(
    work.turn,
    Effect.promise(() => setImmediate()),
  );
  const built = runTestPromise(
    Effect.suspend(() => runStepsOneAtATime(counted(count, 20), between)),
  );
  while (count.steps < 3) await setImmediate();
  // Settings is pushed over Home.
  home.set(false);
  const stoppedAt = count.steps;
  for (let i = 0; i < 20; i++) await setImmediate();
  assert.ok(count.steps <= stoppedAt + 1, `${count.steps - stoppedAt} steps ran off Home`);
  const offHome = count.steps;
  home.set(true);
  assert.equal(await built, "done");
  assert.equal(count.steps, 20);
  assert.ok(offHome < 20);
});

test("someone off Home waiting for the work lets it run while they wait", async () => {
  const work = createHomeWork();
  const home = sightOf(false);
  work.follow(home.sight);
  const count = { steps: 0 };
  const between = Effect.andThen(
    work.turn,
    Effect.promise(() => setImmediate()),
  );
  // A Magic Queue started from Search waits for the snapshot Home's build reads.
  const result = await runTestPromise(
    work.wanted(Effect.suspend(() => runStepsOneAtATime(counted(count, 5), between))),
  );
  assert.equal(result, "done");
  assert.equal(count.steps, 5);
  // Once nobody waits, Home's gate closes again.
  let ran = false;
  void runTestPromise(work.turn).then(() => (ran = true));
  await setImmediate();
  assert.equal(ran, false);
});

test("a Home screen that unmounts stops holding the gate open", async () => {
  const work = createHomeWork();
  const home = sightOf(true);
  const stop = work.follow(home.sight);
  stop();
  let ran = false;
  void runTestPromise(work.turn).then(() => (ran = true));
  await setImmediate();
  assert.equal(ran, false);
});

test("Home's work waits until Home's first content has been drawn (#1487)", async () => {
  const work = createHomeWork();
  const drawn = work.waitForContent();
  const home = sightOf(true);
  work.follow(home.sight);
  let ran = false;
  void runTestPromise(work.turn).then(() => (ran = true));
  await setImmediate();
  assert.equal(ran, false);
  drawn();
  await setImmediate();
  assert.equal(ran, true);
});

test("someone off Home waiting for the work doesn't wait for Home's content", async () => {
  const work = createHomeWork();
  work.waitForContent();
  work.follow(sightOf(true).sight);
  assert.equal(await runTestPromise(work.wanted(Effect.as(work.turn, "ran"))), "ran");
});

/** Stepped work with one step a slice, as a long build's slices go. */
const runStepsOneAtATime = <A>(steps: Generator<void, A>, between: Effect.Effect<void>) =>
  pacedSteps(
    steps,
    () => ({ between, sliceMs: 1_000, maxSteps: 1 }),
    () => 0,
  );

// Home's screen follows its sight after the frame (`useHomeWorkSight`, #1554): on a return its
// mix work waits for Home's first frame, so none of it runs between the tap and that frame.
test("on a return to Home, its work waits for Home's first frame", async () => {
  const work = createHomeWork();
  const home = sightOf(true);
  const due: (() => void)[] = [];
  const draw = () => {
    for (const run of due.splice(0)) run();
  };
  work.follow(
    sightAfterFrame(home.sight, {
      request: (run) => due.push(run),
      cancel: () => {},
    }),
  );
  home.set(false);
  let ran = false;
  void runTestPromise(work.turn).then(() => (ran = true));
  home.set(true);
  await setImmediate();
  assert.equal(ran, false, "not inside the switch");
  draw();
  await setImmediate();
  assert.equal(ran, false, "the first frame's callback comes before it paints");
  draw();
  await setImmediate();
  assert.equal(ran, true, "once Home's first frame is drawn");
});

/** A clock and timers the test moves by hand, and a finger it puts down and lifts. */
const quietHost = (weak: boolean) => {
  let now = 0;
  let down = false;
  const timers = new Set<{ at: number; run: () => void }>();
  const listeners = new Set<() => void>();
  const finger = (next: boolean) => {
    down = next;
    for (const listener of listeners) listener();
  };
  return {
    source: {
      weak,
      now: () => now,
      schedule: (ms: number, run: () => void) => {
        const timer = { at: now + ms, run };
        timers.add(timer);
        return () => {
          timers.delete(timer);
        };
      },
      finger: {
        isDown: () => down,
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
      },
    },
    /** Moves the clock to [to], running each timer due by then. */
    advance: async (to: number) => {
      now = to;
      for (const timer of [...timers].sort((a, b) => a.at - b.at)) {
        if (timer.at > now) continue;
        timers.delete(timer);
        timer.run();
      }
      await setImmediate();
    },
    down: () => finger(true),
    lift: () => finger(false),
  };
};

/** Whether [turn] has resumed; the test reads it as it moves the clock. */
const started = (turn: Effect.Effect<void>) => {
  const state = { ran: false };
  void runTestPromise(turn).then(() => (state.ran = true));
  return state;
};

test("on a weak phone, Home's work waits out the start delay after Home first settles", async () => {
  const host = quietHost(true);
  const work = createHomeWork();
  work.quietWith(host.source);
  await host.advance(1_000);
  work.follow(sightOf(true).sight);
  const turn = started(work.turn);
  await host.advance(1_000 + HOME_WORK_QUIET.startDelayMs - 1);
  assert.equal(turn.ran, false, "inside the start delay");
  await host.advance(1_000 + HOME_WORK_QUIET.startDelayMs);
  assert.equal(turn.ran, true, "once the start delay is over");
});

test("on a weak phone, Home's work takes no turn until the owner stops touching for the quiet time", async () => {
  const host = quietHost(true);
  const work = createHomeWork();
  work.quietWith(host.source);
  work.follow(sightOf(true).sight);
  await host.advance(60_000);
  // A run of tab switches: a tap every second.
  host.down();
  const turn = started(work.turn);
  for (let at = 60_000; at < 65_000; at += 1_000) {
    host.down();
    await host.advance(at + 100);
    host.lift();
    await host.advance(at + 1_000);
    assert.equal(turn.ran, false, `between taps, at ${at + 1_000} ms`);
  }
  await host.advance(64_100 + HOME_WORK_QUIET.quietMs);
  assert.equal(turn.ran, true, "once the owner stopped");
  const stats = work.quietStats();
  assert.equal(stats.holds, 1);
  assert.equal(stats.heldMs, 64_100 + HOME_WORK_QUIET.quietMs - 60_000);
});

test("on a weak phone, someone off Home waiting for the work still opens it at once", async () => {
  const host = quietHost(true);
  const work = createHomeWork();
  work.quietWith(host.source);
  work.follow(sightOf(false).sight);
  host.down();
  assert.equal(await runTestPromise(work.wanted(Effect.as(work.turn, "ran"))), "ran");
});

test("a strong phone's Home work doesn't wait for quiet", async () => {
  const host = quietHost(false);
  const work = createHomeWork();
  work.quietWith(host.source);
  work.follow(sightOf(true).sight);
  host.down();
  assert.equal(await runTestPromise(Effect.as(work.turn, "ran")), "ran");
  assert.equal(work.quietStats().holds, 0);
});

test("on a weak phone, the quiet-only turn waits for quiet but not for Home's sight", async () => {
  const host = quietHost(true);
  const work = createHomeWork();
  work.quietWith(host.source);
  const home = sightOf(true);
  work.follow(home.sight);
  await host.advance(30_000);
  // A mix's page is pushed over Home: Home is out of sight, the tap just lifted.
  host.down();
  home.set(false);
  host.lift();
  const turn = started(work.quietTurn);
  await host.advance(30_000 + HOME_WORK_QUIET.quietMs - 1);
  assert.equal(turn.ran, false, "inside the quiet");
  await host.advance(30_000 + HOME_WORK_QUIET.quietMs);
  assert.equal(turn.ran, true, "once quiet, Home out of sight or not");
});

test("a strong phone's quiet-only turn runs at once", async () => {
  const host = quietHost(false);
  const work = createHomeWork();
  work.quietWith(host.source);
  host.down();
  assert.equal(await runTestPromise(Effect.as(work.quietTurn, "ran")), "ran");
});
