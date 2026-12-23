import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  applyPlayerSync,
  EMPTY_QUEUE,
  keysToLoad,
  planPlayerSync,
  reduceQueue,
  swappedKeys,
  withOutdated,
} from "./index.ts";
import type { PlayerList, SyncStep } from "./index.ts";

const list = (keys: string, currentKey: string | null = null): PlayerList => ({
  keys: keys === "" ? [] : keys.split(" "),
  currentKey,
});

const queue = (keys: string, index: number) => ({
  keys: keys === "" ? [] : keys.split(" "),
  index,
});

/** Applies the steps one by one, checking the playing item is never removed along the way. */
const run = (player: PlayerList, steps: readonly SyncStep[]): PlayerList => {
  let state = player;
  for (const step of steps) {
    const next = applyPlayerSync(state, [step]);
    if (step.type === "edit" && state.currentKey !== null) {
      assert.ok(next.keys.includes(state.currentKey), `edit removed ${state.currentKey}`);
    }
    state = next;
  }
  return state;
};

describe("planPlayerSync", () => {
  test("loads the whole list into an empty player", () => {
    const steps = planPlayerSync(list(""), queue("1 2 3", 1));
    assert.deepEqual(steps, [{ type: "replace", keys: ["1", "2", "3"], index: 1 }]);
    assert.deepEqual(run(list(""), steps), list("1 2 3", "2"));
  });

  test("replaces the list when the new current entry isn't loaded yet", () => {
    const steps = planPlayerSync(list("1 2 3", "2"), queue("4 5", 0));
    assert.deepEqual(steps, [{ type: "replace", keys: ["4", "5"], index: 0 }]);
  });

  test("clears the player when the queue is empty", () => {
    assert.deepEqual(planPlayerSync(list("1 2", "1"), queue("", -1)), [{ type: "clear" }]);
    assert.deepEqual(planPlayerSync(list(""), queue("", -1)), []);
    assert.deepEqual(run(list("1 2", "1"), [{ type: "clear" }]), list(""));
  });

  test("does nothing when the player already matches", () => {
    assert.deepEqual(planPlayerSync(list("1 2 3", "2"), queue("1 2 3", 1)), []);
  });

  test("seeks when only the current entry changed, saying where the player holds it", () => {
    assert.deepEqual(planPlayerSync(list("1 2 3", "1"), queue("1 2 3", 2)), [
      { type: "seek", key: "3", index: 2 },
    ]);
  });

  test("seeks to where the entry is loaded before the edits that follow move it", () => {
    const steps = planPlayerSync(list("1 2 3 4", "1"), queue("2 3 4 1", 2));
    assert.deepEqual(steps[0], { type: "seek", key: "4", index: 3 });
  });

  test("inserts lined-up entries without touching the playing item", () => {
    const steps = planPlayerSync(list("1 2 3", "2"), queue("1 2 9 3", 1));
    assert.deepEqual(steps, [{ type: "edit", at: 2, removeCount: 0, insertKeys: ["9"] }]);
  });

  test("removes entries on both sides of the playing item", () => {
    const player = list("1 2 3 4 5", "3");
    const steps = planPlayerSync(player, queue("1 3 5", 1));
    assert.deepEqual(run(player, steps), list("1 3 5", "3"));
    assert.ok(steps.every((step) => step.type === "edit"));
  });

  test("reorders everything around the playing item for a shuffle toggle", () => {
    const player = list("1 2 3 4 5 6 7 8", "4");
    const target = queue("4 9 7 1 8 3 6 2 5", 0);
    const steps = planPlayerSync(player, target);
    assert.ok(steps.every((step) => step.type === "edit"));
    assert.deepEqual(run(player, steps), list("4 9 7 1 8 3 6 2 5", "4"));
  });

  test("follows a new current entry and edits the list in one plan", () => {
    const player = list("1 2 3 4", "1");
    const steps = planPlayerSync(player, queue("2 3 4 1", 2));
    assert.deepEqual(run(player, steps), list("2 3 4 1", "4"));
    assert.ok(!steps.some((step) => step.type === "replace"));
  });

  test("keeps edits small in a long list", () => {
    const keys = Array.from({ length: 10_000 }, (_, i) => String(i + 1));
    const player: PlayerList = { keys, currentKey: "5000" };
    const target = [...keys.slice(0, 5000), "10001", ...keys.slice(5000)];
    const steps = planPlayerSync(player, { keys: target, index: 4999 });
    assert.deepEqual(steps, [{ type: "edit", at: 5000, removeCount: 0, insertKeys: ["10001"] }]);
  });
});

describe("keysToLoad", () => {
  test("is empty for a skip, without looking through the player's list", () => {
    const player = {
      get keys(): readonly string[] {
        throw new Error("read the whole list");
      },
      currentKey: "1",
    };
    assert.deepEqual(keysToLoad(player, [{ type: "seek", key: "3", index: 2 }]), []);
    assert.deepEqual(keysToLoad(player, [{ type: "clear" }]), []);
  });

  test("names only the inserted keys the player doesn't hold yet", () => {
    const player = list("1 2 3 4", "1");
    const steps = planPlayerSync(player, queue("2 9 3 4 1 8", 4));
    assert.deepEqual(keysToLoad(player, steps).toSorted(), ["8", "9"]);
  });

  test("names the new keys of a replaced list", () => {
    const player = list("1 2", "1");
    assert.deepEqual(keysToLoad(player, planPlayerSync(player, queue("5 2 6", 0))), ["5", "6"]);
  });

  test("is empty for an edit that only removes", () => {
    const player = list("1 2 3", "2");
    assert.deepEqual(keysToLoad(player, planPlayerSync(player, queue("2", 0))), []);
  });
});

describe("entries that play another track under their own key", () => {
  const before = reduceQueue(EMPTY_QUEUE, {
    type: "play",
    trackIds: ["a", "b", "c", "d"],
    startIndex: 1,
    context: { kind: "songs", id: null },
  }).state;
  const keys = before.entries.map((entry) => entry.key);
  const held: PlayerList = { keys, currentKey: keys[1]! };
  const swap = (...tracks: string[]) => {
    const becomes = new Map(tracks.map((track) => [track, `yt:${track}`]));
    const { state } = reduceQueue(before, { type: "filesStreamed", becomes });
    const player = withOutdated(held, new Set(swappedKeys(before, state)));
    const list = { keys: state.entries.map((entry) => entry.key), index: state.index };
    const steps = planPlayerSync(player, list);
    return { list, steps, loads: keysToLoad(player, steps), after: run(player, steps) };
  };

  test("are loaded again around the playing item, which isn't touched", () => {
    const { list, steps, loads, after } = swap("a", "c");
    assert.deepEqual(steps, [
      { type: "edit", at: 2, removeCount: 1, insertKeys: [keys[2]] },
      { type: "edit", at: 0, removeCount: 1, insertKeys: [keys[0]] },
    ]);
    assert.deepEqual(loads, [keys[2], keys[0]]);
    assert.deepEqual(after, { keys: list.keys, currentKey: keys[1] });
  });

  test("are sent along when the playing one is loaded again too, the others reused", () => {
    const { list, steps, loads } = swap("b", "c");
    assert.deepEqual(steps, [{ type: "replace", keys: list.keys, index: 1 }]);
    assert.deepEqual(loads, [list.keys[1], keys[2]]);
  });

  test("none swapped, the player is as it was", () => {
    assert.deepEqual(swappedKeys(before, before), []);
    assert.equal(withOutdated(held, new Set()), held);
  });
});
