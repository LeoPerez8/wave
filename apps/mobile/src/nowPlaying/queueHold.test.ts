import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

import { makeQueueHold } from "./queueHold.ts";

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout"] });
});

const queue = () => {
  const hold = makeQueueHold();
  const at = { stops: 0 };
  hold.stopsBy(() => void at.stops++);
  return { hold, at, held: () => hold.held.get() };
};

test("the list is held from the tap to the end of its turn, and stopped at each", () => {
  const { hold, at, held } = queue();
  hold.ask(true);
  assert.deepEqual([held(), at.stops], [true, 1]);
  hold.turn.take();
  assert.equal(at.stops, 2, "the finger can have flung it before Android knew");
  hold.ask(null);
  mock.timers.tick(10_000);
  assert.equal(held(), true);
  hold.turn.give();
  assert.equal(held(), false);
});

test("a tap that brings no order gives the list back, when it says so or after a while", () => {
  const { hold, held } = queue();
  hold.ask(true);
  hold.ask(null);
  assert.equal(held(), false);
  hold.ask(false);
  mock.timers.tick(1_999);
  assert.equal(held(), true);
  mock.timers.tick(1);
  assert.equal(held(), false);
});

test("a tap during a turn keeps the list held into its own", () => {
  const { hold, held } = queue();
  hold.ask(true);
  hold.turn.take();
  hold.ask(false);
  hold.turn.give();
  assert.equal(held(), true);
  hold.turn.take();
  hold.turn.give();
  assert.equal(held(), false);
});

test("the turn's end gives the list back though the tap is still being worked on", () => {
  const { hold, held } = queue();
  hold.ask(true);
  hold.turn.take();
  hold.turn.give();
  assert.equal(held(), false);
});
