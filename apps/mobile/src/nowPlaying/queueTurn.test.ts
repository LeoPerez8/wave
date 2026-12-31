import assert from "node:assert/strict";
import { test } from "node:test";

import type { QueueState } from "@wave/core";

import { queueTurn, type QueueTurn } from "./queueTurn.ts";

const at = (index: number, keys = "a b c d"): QueueState => ({
  context: null,
  entries: keys.split(" ").map((key) => ({ key, trackId: key, contextIndex: null })),
  index,
  shuffle: false,
  repeat: "off",
  nextKey: 9,
});
/** Tells the turn each of [news], a queue and the player's item, and lists the songs that rose. */
const rises = (...news: [QueueState, string][]): (string | null)[] => {
  let was: QueueTurn | null = null;
  return news.flatMap(([queue, item]) => {
    const { now, rises: rose } = queueTurn(was, queue, item);
    was = now;
    return rose ? [now.key] : [];
  });
};

test("the next song rises once, whether the queue or the player says it first", () => {
  assert.deepEqual(rises([at(0), "a"], [at(1), "a"], [at(1), "b"]), ["b"]);
  assert.deepEqual(rises([at(0), "a"], [at(0), "b"], [at(1), "b"]), ["b"]);
});

test("quick skips rise one by one, though the player lags behind them", () => {
  assert.deepEqual(rises([at(0), "a"], [at(1), "a"], [at(2), "a"], [at(2), "b"], [at(2), "c"]), [
    "b",
    "c",
  ]);
});

test("going back or jumping further down doesn't rise, and the song after that does", () => {
  assert.deepEqual(rises([at(1), "b"], [at(0), "b"], [at(0), "a"], [at(1), "a"]), ["b"]);
  assert.deepEqual(rises([at(0), "a"], [at(2), "a"], [at(2), "c"], [at(3), "c"]), ["d"]);
});

test("what comes next follows a queue put in another order", () => {
  assert.deepEqual(rises([at(0), "a"], [at(0, "a c b d"), "a"], [at(1, "a c b d"), "a"]), ["c"]);
});
