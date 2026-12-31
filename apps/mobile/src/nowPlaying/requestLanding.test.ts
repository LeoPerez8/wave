import assert from "node:assert/strict";
import { test } from "node:test";

import { requestLanding, type QueuePlaces } from "./requestLanding.ts";

const LIST: QueuePlaces = {
  top: 100,
  bottom: 700,
  scroll: 0,
  start: 0,
  bar: 48,
  rowHeight: 60,
  added: null,
  status: 0,
};
const ROW = { left: 16, top: 150, right: 368, bottom: 210 };
const landsAt = (index: number, list: Partial<QueuePlaces> = {}) => {
  const landing = requestLanding(ROW, index, { ...LIST, ...list });
  return landing && [landing.to.top, landing.inSight];
};

test("an accepted request lands on its row, below the headings and the Magic Queue's line", () => {
  assert.deepEqual(landsAt(0), [148, true]);
  assert.deepEqual(landsAt(2, { start: 100, scroll: 40 }), [328, true]);
  assert.deepEqual(landsAt(1, { added: 2, status: 30 }), [208, true]);
  assert.deepEqual(landsAt(2, { added: 2, status: 30 }), [100 + 48 + 48 + 30 + 120, true]);
});

test("a place out of sight is left over the nearest edge of the list", () => {
  assert.deepEqual(landsAt(40), [640, false]);
  assert.deepEqual(landsAt(0, { scroll: 200 }), [100, false]);
});

test("a request the list cuts doesn't fly", () => {
  assert.equal(requestLanding({ ...ROW, top: 80, bottom: 140 }, 0, LIST), null);
  assert.equal(requestLanding({ ...ROW, top: 660, bottom: 720 }, 0, LIST), null);
});
