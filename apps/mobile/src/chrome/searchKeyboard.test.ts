import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { followSearchKeyboard, searchKeyboard } from "./searchKeyboard.ts";

// On Search the field and the filter pills ride the keyboard (#1946). What the JS side hears of
// it: the mini player steps aside from the moment it starts opening until it has closed, and
// the lists pad for the height it settles at.

beforeEach(() => followSearchKeyboard("closed", 0));

test("the keyboard counts as up from the moment it starts opening", () => {
  followSearchKeyboard("opening", 0);
  assert.equal(searchKeyboard.get().up, true);
});

test("an open keyboard gives the height it settled at", () => {
  followSearchKeyboard("opening", 120);
  followSearchKeyboard("open", 312);
  assert.deepEqual(searchKeyboard.get(), { up: true, height: 312 });
});

test("a closing keyboard is still up, at its open height, until it has closed", () => {
  followSearchKeyboard("open", 312);
  followSearchKeyboard("closing", 140);
  assert.deepEqual(searchKeyboard.get(), { up: true, height: 312 });
  followSearchKeyboard("closed", 0);
  assert.deepEqual(searchKeyboard.get(), { up: false, height: 0 });
});

test("listeners hear only a change, never a frame of the same state", () => {
  let heard = 0;
  const stop = searchKeyboard.subscribe(() => heard++);
  followSearchKeyboard("opening", 10);
  followSearchKeyboard("opening", 200);
  followSearchKeyboard("open", 312);
  followSearchKeyboard("open", 312);
  stop();
  assert.equal(heard, 2);
});
