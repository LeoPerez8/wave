import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

import { flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs } from "../perf/renderHarness.ts";

const [{ CHECK_ROOM, checkSeen, followChecks, rowAside }] = await loadWithStubs<
  [typeof import("./checkClock.ts")]
>([import.meta.resolve("./checkClock.ts")], flightStubs);

const pass = (ms: number) => {
  for (const tick of phone.running.values()) tick(ms);
  mock.timers.tick(ms);
};
const near = (value: number, wanted: number) =>
  assert.ok(Math.abs(value - wanted) < 0.01, `${value} is not ${wanted}`);

beforeEach(() => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
});

test("a list's checks share one move, and all land in the same call as it ends", () => {
  const landed: number[] = [];
  for (const row of [1, 2, 3]) followChecks(true, () => void landed.push(row));
  assert.equal(phone.running.size, 2, "how shown they are, and how far aside the rows stand");
  assert.equal(checkSeen.get(), 0);
  pass(195);
  near(rowAside.get(), CHECK_ROOM / 2);
  near(checkSeen.get(), 0.5);
  assert.deepEqual(landed, []);
  pass(195);
  near(rowAside.get(), CHECK_ROOM);
  assert.deepEqual(landed, [1, 2, 3]);
  followChecks(false, () => {});
  pass(390);
});

test("the checks land when the UI thread has drawn them there, not when JS's clock says so", () => {
  let landed = 0;
  followChecks(true, () => landed++);
  mock.timers.tick(390);
  assert.equal(landed, 0);
  pass(390);
  assert.equal(landed, 1);
  followChecks(false, () => {});
  pass(390);
});

test("selection left halfway goes back from where the rows are, in the time it took", () => {
  let entered = 0;
  const leaveRow = followChecks(true, () => entered++);
  pass(100);
  const there = rowAside.get();
  assert.ok(there > 0 && there < CHECK_ROOM / 2);
  leaveRow();
  let left = 0;
  followChecks(false, () => left++);
  near(rowAside.get(), there);
  pass(50);
  assert.ok(rowAside.get() < there);
  assert.equal(left, 0);
  pass(50);
  near(rowAside.get(), 0);
  assert.deepEqual([entered, left], [0, 1]);
});

test("a list selected after another went away selecting starts from the start", () => {
  followChecks(true, () => {});
  pass(390);
  followChecks(true, () => {});
  assert.equal(rowAside.get(), 0);
  pass(390);
});
