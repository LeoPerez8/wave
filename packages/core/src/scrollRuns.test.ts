import assert from "node:assert/strict";
import { test } from "node:test";

import { createScrollDrags, speedSummaryLine, type ScrollTiming } from "./index.ts";

/** What native code answers: how many runs it lost, then start, moving, lost, longest, frames. */
const runs = (...kept: (readonly [number, number, number, number])[]): number[] => [
  0,
  ...kept.flatMap((run) => [...run, 10]),
];
const summary = (scrolls: readonly ScrollTiming[]): string =>
  speedSummaryLine({
    since: 0,
    version: "1",
    commit: "abc",
    taps: [],
    screens: [],
    interactions: [{ kind: "scroll", screen: "/songs", count: scrolls.length }],
    scrolls,
  }) ?? "";

test("a scroll's number is what it lost for each second its list moved", () => {
  const drags = createScrollDrags();
  drags.began(1_010, "/songs");
  assert.deepEqual(drags.take(runs([1_000, 2_000, 30, 40])), [
    { screen: "/songs", lostMsPerSecond: 15, longestGapMs: 40 },
  ]);
  assert.deepEqual(drags.take(runs([1_000, 2_000, 30, 40])), [], "it starts over");
});

test("a finger that rests and goes on makes one scroll, and its rest counts for nothing", () => {
  const drags = createScrollDrags();
  drags.began(1_010, "/songs");
  drags.began(9_000, "/albums");
  assert.deepEqual(drags.take(runs([1_000, 500, 0, 9], [3_000, 500, 10, 20], [9_000, 200, 0, 8])), [
    { screen: "/songs", lostMsPerSecond: 10, longestGapMs: 20 },
    { screen: "/albums", lostMsPerSecond: 0, longestGapMs: 8 },
  ]);
});

test("what moved with no finger belongs to no scroll", () => {
  const drags = createScrollDrags();
  assert.deepEqual(drags.take(runs([1_000, 500, 400, 400])), []);
  drags.began(1_000, "/songs");
  const [only] = drags.take(runs([1_000, 500, 0, 9], [60_000, 500, 400, 400]));
  assert.equal(only?.lostMsPerSecond, 0);
});

test("a drag JS heard late, because it was blocked, still gets its run", () => {
  const drags = createScrollDrags();
  drags.began(1_900, "/songs");
  assert.equal(drags.take(runs([1_000, 600, 300, 300]))[0]?.lostMsPerSecond, 500);
});

test("a scroll nothing was seen of is unmeasured, not smooth", () => {
  const drags = createScrollDrags();
  drags.began(1_000, "/songs");
  drags.began(5_000, "/songs");
  const scrolls = drags.take(runs([5_000, 60, 0, 9]));
  assert.deepEqual(
    scrolls.map(({ lostMsPerSecond }) => lostMsPerSecond),
    [null, null],
  );
  assert.doesNotMatch(summary(scrolls), /ms\/s/);
});

test("the drags kept are bounded, the newest staying", () => {
  const drags = createScrollDrags();
  for (let i = 0; i < 300; i++) drags.began(i * 10_000, `/${i}`);
  const scrolls = drags.take(runs([2_990_000, 1_000, 5, 20]));
  assert.equal(scrolls.length, 256);
  assert.deepEqual(scrolls.at(-1), { screen: "/299", lostMsPerSecond: 5, longestGapMs: 20 });
});

test("the summary tells the scrolls in all and by screen, by pattern", () => {
  const scroll = (screen: string, lostMsPerSecond: number | null, longestGapMs = 20) => ({
    screen,
    lostMsPerSecond,
    longestGapMs,
  });
  assert.match(
    summary([
      scroll("/songs", 2),
      scroll("/songs", 12, 80),
      scroll("/artist/[id]", 0.4),
      scroll("/artist/[id]", null),
    ]),
    /; scroll 4 \(3 measured\) lost median 2 ms\/s p90 12 ms\/s, 1 over 5 ms\/s, longest gap 80 ms; scroll on \/songs 2 lost median 7 ms\/s p90 12 ms\/s, 1 over 5 ms\/s, longest gap 80 ms; scroll on \/artist\/\[id\] 2 \(1 measured\) lost median 0.4 ms\/s p90 0.4 ms\/s, 0 over 5 ms\/s, longest gap 20 ms; slow 0,/,
  );
});
