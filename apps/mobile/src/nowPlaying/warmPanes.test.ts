import assert from "node:assert/strict";
import { test } from "node:test";

import { createWarmPanes, WARM_AFTER_CLOSE_MS, type WarmPanes } from "./warmPanes.ts";

const harness = () => {
  const timers: { run: () => void; ms: number; cancelled: boolean }[] = [];
  let memory: (() => void) | undefined;
  const changes: WarmPanes[] = [];
  let turns: (() => void)[] = [];
  const panes = createWarmPanes({
    changed: (warm) => changes.push(warm),
    free: (run) => {
      turns.push(run);
      return () => {
        turns = turns.filter((turn) => turn !== run);
      };
    },
    schedule: (run, ms) => {
      const timer = { run, ms, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
    onMemoryWarning: (listener) => {
      memory = listener;
      return () => {
        memory = undefined;
      };
    },
  });
  const elapse = () => {
    for (const timer of timers.splice(0)) if (!timer.cancelled) timer.run();
  };
  const freeTurn = () => turns.shift()?.();
  /** Settles the sheet open with both panes warm. */
  const settle = () => {
    panes.send({ type: "settled" });
    freeTurn();
  };
  const waiting = () => turns.length;
  return {
    panes,
    changes,
    timers,
    elapse,
    freeTurn,
    settle,
    waiting,
    warnMemory: () => memory?.(),
  };
};
const COLD: WarmPanes = { queue: false, related: false };
const QUEUE_ONLY: WarmPanes = { queue: true, related: false };
const WARM: WarmPanes = { queue: true, related: true };

test("the panes warm only once the sheet has settled open", () => {
  const { panes, waiting } = harness();
  panes.send({ type: "shown" });
  assert.deepEqual(panes.panes(), COLD);
  assert.equal(waiting(), 0);
});

test("the Queue warms first and Related in a free turn of its own (#3451)", () => {
  const { panes, changes, freeTurn, waiting } = harness();
  panes.send({ type: "settled" });
  assert.deepEqual(changes, [QUEUE_ONLY]);
  panes.send({ type: "settled" });
  assert.equal(waiting(), 1, "one turn, however often the sheet settles");
  freeTurn();
  assert.deepEqual(changes, [QUEUE_ONLY, WARM]);
  panes.send({ type: "settled" });
  assert.equal(waiting(), 0);
  assert.equal(changes.length, 2);
});

test("closed before Related's turn, it stays cold until the next settled open (#3451)", () => {
  const { panes, freeTurn, waiting } = harness();
  panes.send({ type: "settled" });
  panes.send({ type: "hidden" });
  assert.equal(waiting(), 0);
  assert.deepEqual(panes.panes(), QUEUE_ONLY);
  panes.send({ type: "settled" });
  freeTurn();
  assert.deepEqual(panes.panes(), WARM);
});

test("closed, the panes unmount a few seconds later", () => {
  const { panes, settle, timers, elapse } = harness();
  settle();
  panes.send({ type: "hidden" });
  assert.deepEqual(panes.panes(), WARM);
  assert.equal(timers[0]?.ms, WARM_AFTER_CLOSE_MS);
  elapse();
  assert.deepEqual(panes.panes(), COLD);
});

test("reopened before the wait ends, the panes stay warm", () => {
  const { panes, settle, elapse } = harness();
  settle();
  panes.send({ type: "hidden" });
  panes.send({ type: "shown" });
  elapse();
  assert.deepEqual(panes.panes(), WARM);
});

test("the next settled open warms them again", () => {
  const { panes, settle, elapse, changes } = harness();
  settle();
  panes.send({ type: "hidden" });
  elapse();
  panes.send({ type: "shown" });
  assert.deepEqual(panes.panes(), COLD);
  settle();
  assert.deepEqual(changes, [QUEUE_ONLY, WARM, COLD, QUEUE_ONLY, WARM]);
});

test("a memory warning with the sheet closed unmounts them at once", () => {
  const { panes, settle, warnMemory, timers } = harness();
  settle();
  panes.send({ type: "hidden" });
  warnMemory();
  assert.deepEqual(panes.panes(), COLD);
  assert.equal(timers[0]?.cancelled, true);
});

test("a memory warning with the sheet open keeps them, ready for the swipe", () => {
  const { panes, settle, warnMemory } = harness();
  settle();
  warnMemory();
  assert.deepEqual(panes.panes(), WARM);
});
