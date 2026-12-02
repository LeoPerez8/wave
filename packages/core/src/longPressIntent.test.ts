import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createLongPressIntent,
  LONG_PRESS_PREPARE_MS,
  LONG_PRESS_SLOP_DP,
  longPressPrepareWaitMs,
} from "./index.ts";

test("scrolling taking a press while its anchor is measured prevents the pending menu opening", () => {
  const intent = createLongPressIntent();
  intent.begin(0, 500);
  const request = intent.request();
  assert.notEqual(request, null);
  intent.leave();
  assert.equal(intent.open(request!), false);
});

test("a cancelled long press cannot open a menu after a later song or network read", () => {
  const intent = createLongPressIntent();
  intent.begin(0, 500);
  const request = intent.request()!;
  assert.equal(intent.open(request), true);
  const readCompleted = () => intent.allows(request);
  intent.cancel();
  assert.equal(readCompleted(), false);
});

test("an ordinary long press may slide out of its row and lift while its menu finishes loading", () => {
  const intent = createLongPressIntent();
  intent.begin(0, 500);
  const request = intent.request()!;
  assert.equal(intent.open(request), true);
  assert.equal(intent.leave(), false);
  intent.release();
  assert.equal(intent.allows(request), true);
  assert.equal(intent.open(request), false);
});

test("scrolling before the threshold suppresses a late long-press timer", () => {
  const intent = createLongPressIntent();
  intent.begin(0, 500);
  intent.leave();
  assert.equal(intent.request(), null);
});

test("lifting before the anchor measurement completes suppresses that pending menu", () => {
  const intent = createLongPressIntent();
  intent.begin(0, 500);
  const request = intent.request()!;
  intent.release();
  assert.equal(intent.open(request), false);
});

test("an old measurement or cancellation cannot disturb a newer held menu", () => {
  const intent = createLongPressIntent();
  intent.begin(0, 500);
  const old = intent.request()!;
  intent.begin(0, 500);
  const current = intent.request()!;
  assert.equal(intent.open(old), false);
  assert.equal(intent.cancel(old), false);
  assert.equal(intent.open(current), true);
  assert.equal(intent.allows(current), true);
});

// Preparing a menu during the hold (#1611): the row runs its menu's handler hidden once the
// finger has stayed still, and shows it at the delay.

test("a finger that stays still is prepared once, and its card stays hidden until the delay", () => {
  const intent = createLongPressIntent();
  intent.begin(1000, 500);
  const request = intent.prepare();
  assert.notEqual(request, null);
  assert.equal(intent.prepare(), null);
  assert.equal(intent.hidden(request!), true);
  assert.equal(intent.allows(request!), true);
  // The delay: the prepared handler already ran, so no measurement waits.
  assert.equal(intent.request(), request);
  assert.equal(intent.prepared(request!), true);
  assert.equal(intent.hidden(request!), false);
  assert.equal(intent.allows(request!), true);
  assert.equal(intent.open(request!), false);
});

test("a press that was not prepared opens as before, after its measurement", () => {
  const intent = createLongPressIntent();
  intent.begin(1000, 500);
  const request = intent.request()!;
  assert.equal(intent.prepared(request), false);
  assert.equal(intent.prepare(), null);
  assert.equal(intent.open(request), true);
});

test("a scroll drops the prepared card: a move past the slop or the scroll taking the touch", () => {
  const intent = createLongPressIntent();
  intent.begin(1000, 500);
  const moved = intent.prepare()!;
  assert.equal(intent.moved(LONG_PRESS_SLOP_DP / 2), false);
  assert.equal(intent.moved(LONG_PRESS_SLOP_DP + 1), true);
  assert.equal(intent.allows(moved), false);
  assert.equal(intent.request(), null);

  intent.begin(2000, 500);
  const taken = intent.prepare()!;
  assert.equal(intent.cancel(), true);
  assert.equal(intent.allows(taken), false);
  assert.equal(intent.hidden(taken), false);
});

test("a finger that moved past the slop before resting is never prepared", () => {
  const intent = createLongPressIntent();
  intent.begin(1000, 500);
  intent.moved(LONG_PRESS_SLOP_DP + 1);
  assert.equal(intent.prepare(), null);
});

test("an open menu ignores moves: the finger slides onto an entry", () => {
  const intent = createLongPressIntent();
  intent.begin(1000, 500);
  intent.prepare();
  const request = intent.request()!;
  assert.equal(intent.moved(200), false);
  assert.equal(intent.allows(request), true);
});

test("lifting before the delay drops the prepared card", () => {
  const intent = createLongPressIntent();
  intent.begin(1000, 500);
  const request = intent.prepare()!;
  assert.equal(intent.release(), true);
  assert.equal(intent.allows(request), false);
  assert.equal(intent.request(), null);
});

test("a lift heard after the menu showed but made before the delay is still a tap", () => {
  const intent = createLongPressIntent();
  intent.begin(1000, 110);
  intent.prepare();
  const request = intent.request()!;
  // The finger rose at 1105 ms: 5 ms short of the delay.
  assert.equal(intent.tap(1105), "late");
  assert.equal(intent.allows(request), false);
});

test("a lift after the delay is no tap once the menu opened", () => {
  const intent = createLongPressIntent();
  intent.begin(1000, 110);
  intent.prepare();
  const request = intent.request()!;
  assert.equal(intent.tap(1200), "menu");
  assert.equal(intent.allows(request), true);
  // No long press at all: a plain tap.
  intent.begin(3000, 110);
  assert.equal(intent.tap(3050), "tap");
});

test("a new touch drops what an older one prepared", () => {
  const intent = createLongPressIntent();
  intent.begin(1000, 500);
  const old = intent.prepare()!;
  intent.begin(2000, 500);
  assert.equal(intent.hidden(old), false);
  assert.equal(intent.allows(old), false);
});

test("a row heard on time prepares its menu once the finger has rested, counted from the finger down", () => {
  assert.equal(longPressPrepareWaitMs(0), LONG_PRESS_PREPARE_MS);
  assert.equal(longPressPrepareWaitMs(15), LONG_PRESS_PREPARE_MS - 15);
});

test("a row heard late still waits before preparing, so a tap's queued lift drops it first (#1645)", () => {
  // JS heard the touch 400 ms after the finger went down: a tap's lift is already queued behind it.
  const late = longPressPrepareWaitMs(400);
  assert.ok(late >= LONG_PRESS_PREPARE_MS / 2, `waits ${late} ms`);
  assert.equal(longPressPrepareWaitMs(Number.NaN), LONG_PRESS_PREPARE_MS);
});
