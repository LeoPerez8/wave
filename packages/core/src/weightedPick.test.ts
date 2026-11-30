import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { pickWeighted, playsWeight, seededRandom, type RandomSource } from "./index.ts";

/** The pick as it was before #1585 (an object per item, a sum and a splice per pick). */
const pickedBefore = <T>(
  items: readonly T[],
  count: number,
  weight: (item: T) => number,
  random: RandomSource,
): T[] => {
  const left = items.map((item) => ({ item, weight: weight(item) }));
  const picked: T[] = [];
  while (picked.length < count && left.length > 0) {
    const total = left.reduce((sum, entry) => sum + entry.weight, 0);
    let at = random() * total;
    let index = left.findIndex((entry) => (at -= entry.weight) < 0);
    if (index === -1) index = left.length - 1;
    const [entry] = left.splice(index, 1);
    if (entry !== undefined) picked.push(entry.item);
  }
  return picked;
};

/** A random source answering [values] in turn. */
const scripted = (...values: number[]) => {
  let at = 0;
  return () => values[at++] ?? 0;
};

const WEIGHTS: Record<string, number> = { a: 1, b: 2, c: 1 };
const weightOf = (item: string) => WEIGHTS[item] ?? 0;

describe("A weighted pick", () => {
  test("lands on the item whose share of the total weight the random number falls in", () => {
    // Of a 1, b 2, c 1 (total 4), 0.3 × 4 = 1.2 falls in b's share (1 to 3);
    // of a 1, c 1 (total 2), 0.9 × 2 = 1.8 falls in c's (1 to 2).
    assert.deepEqual(pickWeighted(["a", "b", "c"], 2, weightOf, scripted(0.3, 0.9)), ["b", "c"]);
  });

  test("picks the first item for a random number of 0", () => {
    assert.deepEqual(pickWeighted(["a", "b", "c"], 1, weightOf, scripted(0)), ["a"]);
  });

  test("picks each item once, all of them when asked for more", () => {
    assert.deepEqual(pickWeighted(["a", "b", "c"], 5, weightOf, scripted(0, 0, 0)), [
      "a",
      "b",
      "c",
    ]);
  });

  test("picks nothing when asked for none or given none", () => {
    assert.deepEqual(pickWeighted(["a", "b"], 0, weightOf, scripted(0.5)), []);
    assert.deepEqual(pickWeighted([], 3, weightOf, scripted(0.5)), []);
  });

  test("takes the last item when rounding leaves the number past the end", () => {
    assert.deepEqual(
      pickWeighted(["a", "b", "c"], 1, weightOf, () => 1),
      ["c"],
    );
  });

  test("draws exactly what it drew before #1585, for any weights and random source", () => {
    const random = seededRandom("weights");
    for (let run = 0; run < 200; run++) {
      const items = Array.from({ length: 1 + Math.floor(random() * 40) }, (_, place) => place);
      const weights = items.map(() => 0.01 + random() * 10);
      const count = Math.floor(random() * 12);
      const weight = (item: number) => weights[item]!;
      assert.deepEqual(
        pickWeighted(items, count, weight, seededRandom(`run ${run}`)),
        pickedBefore(items, count, weight, seededRandom(`run ${run}`)),
      );
    }
  });

  test("picks in proportion to weight", () => {
    const random = seededRandom("proportion");
    const counts = { a: 0, b: 0, c: 0 };
    for (let run = 0; run < 4000; run++)
      counts[pickWeighted(["a", "b", "c"], 1, weightOf, random)[0] as "a" | "b" | "c"]++;
    // a 1, b 2, c 1 of 4: about 1000, 2000, 1000.
    assert.ok(Math.abs(counts.a - 1000) < 120, `a ${counts.a}`);
    assert.ok(Math.abs(counts.b - 2000) < 150, `b ${counts.b}`);
    assert.ok(Math.abs(counts.c - 1000) < 120, `c ${counts.c}`);
  });
});

describe("Plays' weight", () => {
  test("grows with the square root of plays plus one", () => {
    assert.deepEqual([0, 3, 8, 99].map(playsWeight), [1, 2, 3, 10]);
  });

  test("still gives no plays (or a bad count) a chance", () => {
    assert.equal(playsWeight(-4), 1);
  });
});
