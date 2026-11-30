/**
 * #1579: a slice of stepped work costs about what its steps cost. The clock is read every few
 * steps, not twice per step; time alone bounds a slice unless a caller caps its steps; the
 * hottest generators take a step per entry or per batch, not per Map operation; and the frame
 * interval is asked of the phone at most once a second.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  createArtistGraphBuild,
  createBackgroundWork,
  finishSteps,
  recommendationFrameBudget,
  runStepSlice,
  sortSteps,
} from "./index.ts";

/** A virtual clock that counts its reads; each step moves it on by [stepMs]. */
const clock = () => {
  let time = 0;
  let reads = 0;
  return {
    now: () => {
      reads += 1;
      return time;
    },
    advance: (ms: number) => (time += ms),
    reads: () => reads,
    at: () => time,
  };
};

function* uniform(advance: (ms: number) => void, count: number, stepMs: number) {
  let taken = 0;
  for (let i = 0; i < count; i++) {
    advance(stepMs);
    taken += 1;
    yield;
  }
  return taken;
}

const stepsOf = (steps: Iterator<void, unknown>): number => {
  let count = 0;
  while (steps.next().done !== true) count += 1;
  return count + 1;
};

describe("a slice reads the clock every few steps, not around each one", () => {
  test("a slice of cheap steps fills its time with far fewer clock reads than steps", () => {
    const time = clock();
    let taken = 0;
    const steps = (function* () {
      for (;;) {
        time.advance(0.001);
        taken += 1;
        yield;
      }
    })();
    const slice = runStepSlice(steps, { now: time.now, sliceMs: 6, maxSteps: Infinity });
    assert.deepEqual(slice, { done: false });
    // Time alone bounds it: far past the 512 steps a slice used to stop at.
    assert.ok(taken > 4000, `${taken} steps`);
    assert.ok(time.at() <= 6 + 1e-9, `slice took ${time.at()} ms`);
    assert.ok(time.reads() * 50 < taken, `${time.reads()} reads for ${taken} steps`);
  });

  test("a step cap still stops a slice exactly, for tests that count steps", () => {
    const time = clock();
    let taken = 0;
    const steps = (function* () {
      for (;;) {
        taken += 1;
        yield;
      }
    })();
    runStepSlice(steps, { now: time.now, sliceMs: 6, maxSteps: 512 });
    assert.equal(taken, 512);
  });

  test("steps a slice can't fit wait for the next, and nothing is lost between slices", () => {
    const time = clock();
    const steps = uniform(time.advance, 10_000, 0.01);
    let slices = 0;
    let longest = 0;
    for (;;) {
      const startedAt = time.at();
      const slice = runStepSlice(steps, { now: time.now, sliceMs: 6, maxSteps: Infinity });
      slices += 1;
      longest = Math.max(longest, time.at() - startedAt);
      if (slice.done) {
        assert.equal(slice.value, 10_000);
        break;
      }
    }
    // 100 ms of work in 6 ms slices.
    assert.ok(slices <= 20, `${slices} slices`);
    assert.ok(longest <= 6 + 1e-9, `longest slice ${longest} ms`);
  });
});

describe("what a perf build hears of stepped work", () => {
  test("slices, steps and time held, by work", () => {
    const time = clock();
    const work = createBackgroundWork({ now: time.now, schedule: () => () => {} });
    const steps = uniform(time.advance, 3000, 0.01);
    while (!work.runSlice("Home artist graph", steps).done);
    const stepped = work.stats().stepped["Home artist graph"]!;
    // The last resume, which returns the result, counts as a step too.
    assert.equal(stepped.steps, 3001);
    assert.equal(stepped.slices, Math.ceil(30 / 8));
    assert.ok(Math.abs(stepped.ms - 30) < 1e-6, `${stepped.ms} ms`);
  });
});

describe("the frame interval", () => {
  test("is asked of the phone at most once a second", () => {
    let now = 0;
    let asked = 0;
    const budget = recommendationFrameBudget({
      now: () => now,
      intervalMs: () => {
        asked += 1;
        return 1000 / 120;
      },
    });
    for (let i = 0; i < 100; i++) {
      now += 5;
      budget.due();
      budget.dueAwaited();
    }
    // 500 ms of checks.
    assert.equal(asked, 1);
    now += 600;
    budget.due();
    assert.equal(asked, 2);
  });
});

describe("the hottest generators take coarse steps", () => {
  const compare = (a: { v: number; i: number }, b: { v: number; i: number }) => a.v - b.v;
  const values = Array.from({ length: 1500 }, (_, i) => ({ v: (i * 7919) % 97, i }));

  test("sortSteps sorts as a stable sort does", () => {
    assert.deepEqual(finishSteps(sortSteps(values, compare)), values.toSorted(compare));
    assert.deepEqual(finishSteps(sortSteps([], compare)), []);
  });

  test("sortSteps takes a step per batch of comparisons, not per comparison", () => {
    // A merge sort of 1,500 values makes about 16,500 moves, and took a step for each.
    assert.ok(stepsOf(sortSteps(values, compare)) < 600);
  });

  test("the artist graph takes a step per catalog entry, page and play", () => {
    const build = createArtistGraphBuild();
    const entries = Array.from({ length: 50 }, (_, i) => ({
      song: { artists: [`Artist ${i}`, `Band ${i}`, `Guest ${i}`] },
      radios: [
        { seed: `artist ${i + 1}`, seedName: `Artist ${i + 1}` },
        { seed: `band ${i + 2}`, seedName: `Band ${i + 2}` },
      ],
    })) as never;
    assert.ok(stepsOf(build.catalog(entries)) <= 51);
    const pages = Array.from({ length: 20 }, (_, i) => ({
      name: `Artist ${i}`,
      similar: Array.from({ length: 10 }, (_, j) => ({ name: `Similar ${j}` })),
    })) as never;
    assert.ok(stepsOf(build.pages(pages)) <= 21);
    const plays = Array.from({ length: 40 }, (_, i) => ({
      trackId: `t${i}`,
      startedAt: i * 200_000,
      listenedMs: 180_000,
      durationMs: 180_000,
      artists: [`Artist ${i % 5}`, `Band ${i % 3}`],
    })) as never;
    assert.ok(stepsOf(build.plays(plays)) <= 41);
    const finish = build.finish();
    let count = 0;
    let next = finish.next();
    while (next.done !== true) {
      count += 1;
      next = finish.next();
    }
    assert.ok(next.value.edges.size > 0);
    // A step per artist's row, not per edge.
    assert.ok(count <= 3 * next.value.names.size + 2 * next.value.names.size, `${count} steps`);
  });
});
