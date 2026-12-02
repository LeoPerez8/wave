import assert from "node:assert/strict";
import { test } from "node:test";

import { createMenuPress } from "./menuPress.ts";

const harness = () => {
  const press = createMenuPress();
  const heard: (number | null)[] = [];
  press.subscribe(() => heard.push(press.current()?.key ?? null));
  return { press, heard };
};

test("a finger is down on a menu row from its touch until that press ends", () => {
  const { press, heard } = harness();
  assert.equal(press.current(), null);
  press.down(7, 1200);
  assert.deepEqual(press.current(), { key: 7, at: 1200 });
  press.end(7);
  assert.equal(press.current(), null);
  assert.deepEqual(heard, [7, null]);
});

test("an older row's end leaves a newer row's press down", () => {
  const { press, heard } = harness();
  press.down(1, 10);
  press.down(2, 20);
  press.end(1);
  assert.deepEqual(press.current(), { key: 2, at: 20 });
  assert.deepEqual(heard, [1, 2]);
});

test("ending a press twice, or with none down, tells no one", () => {
  const { press, heard } = harness();
  press.end(3);
  press.down(3, 0);
  press.end(3);
  press.end(3);
  press.lifted();
  assert.deepEqual(heard, [3, null]);
});

test("every finger lifting ends whatever press is down", () => {
  const { press, heard } = harness();
  press.down(4, 0);
  press.lifted();
  assert.equal(press.current(), null);
  assert.deepEqual(heard, [4, null]);
});

test("an unsubscribed listener hears nothing more", () => {
  const press = createMenuPress();
  let calls = 0;
  const stop = press.subscribe(() => calls++);
  press.down(1, 0);
  stop();
  press.end(1);
  assert.equal(calls, 1);
});
