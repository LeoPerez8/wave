import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { HOME_WORK_QUIET, homeWorkOpensAt, type HomeWorkQuiet } from "./index.ts";

/** A weak phone, Home settled at 1 s, nobody waiting, no touch yet. */
const weak: HomeWorkQuiet = {
  weak: true,
  wanted: false,
  fingerDown: false,
  touchedAt: null,
  settledAt: 1_000,
};

describe("Home's work waits for the owner to stop navigating, on a weak phone", () => {
  test("none in the first seconds after Home first settles", () => {
    assert.equal(homeWorkOpensAt(weak), 1_000 + HOME_WORK_QUIET.startDelayMs);
  });

  test("nothing opens before Home has settled", () => {
    assert.equal(homeWorkOpensAt({ ...weak, settledAt: null }), Number.POSITIVE_INFINITY);
  });

  test("a finger on Wave holds it", () => {
    assert.equal(homeWorkOpensAt({ ...weak, fingerDown: true }), Number.POSITIVE_INFINITY);
  });

  test("after a lift, it waits for the quiet time", () => {
    const touchedAt = 60_000;
    assert.equal(homeWorkOpensAt({ ...weak, touchedAt }), touchedAt + HOME_WORK_QUIET.quietMs);
  });

  test("a touch during the start delay waits for whichever ends later", () => {
    const early = 1_500;
    assert.equal(
      homeWorkOpensAt({ ...weak, touchedAt: early }),
      1_000 + HOME_WORK_QUIET.startDelayMs,
    );
    const late = 1_000 + HOME_WORK_QUIET.startDelayMs - 100;
    assert.equal(homeWorkOpensAt({ ...weak, touchedAt: late }), late + HOME_WORK_QUIET.quietMs);
  });

  test("someone waiting for the work opens it at once, finger down or not", () => {
    const open = Number.NEGATIVE_INFINITY;
    assert.equal(homeWorkOpensAt({ ...weak, wanted: true }), open);
    assert.equal(homeWorkOpensAt({ ...weak, wanted: true, fingerDown: true }), open);
    assert.equal(homeWorkOpensAt({ ...weak, wanted: true, settledAt: null }), open);
  });

  test("a strong phone keeps today's gate: no quiet, no start delay", () => {
    const strong = { ...weak, weak: false };
    const open = Number.NEGATIVE_INFINITY;
    assert.equal(homeWorkOpensAt(strong), open);
    assert.equal(homeWorkOpensAt({ ...strong, fingerDown: true, touchedAt: 5_000 }), open);
    assert.equal(homeWorkOpensAt({ ...strong, settledAt: null }), open);
  });

  test("the limits can be given", () => {
    const limits = { quietMs: 200, startDelayMs: 0 };
    assert.equal(homeWorkOpensAt({ ...weak, touchedAt: 3_000 }, limits), 3_200);
    assert.equal(homeWorkOpensAt(weak, limits), 1_000);
  });
});
