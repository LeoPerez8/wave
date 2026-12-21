import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  BEAT_OFFSET,
  smartTransition,
  beatJoinPicture,
  readBeatOffset,
  readSmartCrossfade,
  snapBeatOffset,
} from "./index.ts";

describe("Smart Crossfade setting", () => {
  test("on by default, off only when stored off", () => {
    assert.equal(readSmartCrossfade(null), true);
    assert.equal(readSmartCrossfade("true"), true);
    assert.equal(readSmartCrossfade("false"), false);
  });

  test("the beats slider holds whole beats from −3 to +3, on the beat by default", () => {
    assert.equal(BEAT_OFFSET.default, 0);
    assert.equal(readBeatOffset(null), 0);
    assert.equal(readBeatOffset("-2"), -2);
    assert.equal(readBeatOffset("1.4"), 1);
    assert.equal(snapBeatOffset(9), 3);
    assert.equal(snapBeatOffset(-9), -3);
    assert.equal(readBeatOffset("junk"), 0);
  });
});

describe("beatJoinPicture", () => {
  test("on the beat, the next song's first beat lands where the playing one's next beat would", () => {
    const picture = beatJoinPicture(0);
    assert.deepEqual(picture.current.beats, [0, 1, 2, 3]);
    assert.equal(picture.next.beats[0], picture.nextBeatAt);
    assert.equal(picture.overlap, null);
    assert.equal(picture.pause, null);
  });

  test("below zero the two overlap for that many beats", () => {
    const picture = beatJoinPicture(-2);
    assert.equal(picture.next.beats[0], 2);
    assert.deepEqual(picture.overlap, { from: 2, to: 4 });
    assert.equal(picture.pause, null);
  });

  test("across the overlap the playing song fades out as the next fades in", () => {
    const picture = beatJoinPicture(-2);
    assert.deepEqual(picture.current.levels, [1, 1, 2 / 3, 1 / 3]);
    assert.deepEqual(picture.next.levels, [1 / 3, 2 / 3, 1, 1]);
  });

  test("without an overlap every beat is at full level", () => {
    for (const offset of [0, 2]) {
      const picture = beatJoinPicture(offset);
      assert.ok([...picture.current.levels, ...picture.next.levels].every((level) => level === 1));
    }
  });

  test("above zero a pause of that many beats sits between them", () => {
    const picture = beatJoinPicture(3);
    assert.equal(picture.next.beats[0], 7);
    assert.deepEqual(picture.pause, { from: 4, to: 7 });
    assert.equal(picture.overlap, null);
  });

  test("every offset shares one timeline, and the next song's beats fit inside it", () => {
    const spans = new Set<number>();
    for (let offset = BEAT_OFFSET.min; offset <= BEAT_OFFSET.max; offset++) {
      const picture = beatJoinPicture(offset);
      spans.add(picture.span);
      assert.ok(picture.next.beats.every((beat) => beat >= 0 && beat < picture.span));
    }
    assert.equal(spans.size, 1);
  });
});

const first = { albumId: 7, discNumber: 1, trackNumber: 3 };
const next = { ...first, trackNumber: 4 };
test("only consecutive tracks on one disc ignore the chosen offset", () => {
  assert.equal(smartTransition(first, next, 10000, -2).rule, "sameDisc");
  for (const other of [
    { ...next, albumId: 8 },
    { ...next, discNumber: 2 },
    { ...next, trackNumber: 5 },
    { ...next, trackNumber: null },
  ]) {
    assert.equal(smartTransition(first, other, 10000, -2).rule, "plain");
  }
});

test("plain joins start from zero with matching fades or silence at every offset", () => {
  for (const [beats, at, fade, pause] of [
    [-3, 8500, 1500, 0],
    [-2, 9000, 1000, 0],
    [-1, 9500, 500, 0],
    [0, 10000, 0, 0],
    [1, 10500, 0, 500],
    [2, 11000, 0, 1000],
    [3, 11500, 0, 1500],
  ] as const) {
    const plan = smartTransition(first, null, 10000, beats);
    assert.deepEqual(
      [plan.startAtMs, plan.startFromMs, plan.fadeInMs, plan.fadeOutMs, plan.pauseMs],
      [at, 0, fade, fade, pause],
    );
  }
  assert.equal(smartTransition(first, next, 10000, 3).startAtMs, 10000);
  assert.equal(smartTransition(first, null, 1000, -3).fadeInMs, 500);
});

const tail = { trimMs: 9600, beatMs: 9000, periodMs: 400, confidence: 0.89 };
const head = { trimMs: 2400, beatMs: 2450, periodMs: 410, confidence: 0.82 };
test("the next attack lands on the outgoing pulse with whole beat ramps or silence", () => {
  for (const [offset, target, fade, pause] of [
    [-3, 8200, 1200, 0],
    [-2, 8600, 800, 0],
    [-1, 9000, 400, 0],
    [0, 9400, 0, 0],
    [1, 9800, 0, 400],
    [2, 10200, 0, 800],
    [3, 10600, 0, 1200],
  ] as const) {
    const plan = smartTransition(null, null, 10000, offset, tail, head);
    assert.equal(plan.rule, "beat");
    assert.deepEqual(
      [
        plan.startAtMs,
        plan.startFromMs,
        plan.audibleAtMs,
        plan.endMs,
        plan.fadeInMs,
        plan.fadeOutMs,
        plan.pauseMs,
      ],
      [target - 2050, 400, target, 9400, fade, fade, pause],
    );
  }
  assert.equal(smartTransition(first, next, 10000, -3, tail, head).rule, "sameDisc");
  const short = smartTransition(null, null, 10000, 0, tail, { ...head, trimMs: 100, beatMs: 110 });
  assert.deepEqual([short.startAtMs, short.startFromMs], [9290, 0]);
});

test("compatible tempos include half and double time and the 15% boundary", () => {
  for (const periodMs of [400, 800, 460, 920])
    assert.equal(smartTransition(null, null, 10000, 0, tail, { ...head, periodMs }).rule, "beat");
  assert.equal(
    smartTransition(null, null, 10000, 0, { ...tail, periodMs: 800 }, { ...head, periodMs: 400 })
      .rule,
    "beat",
  );
  for (const periodMs of [461, 610, 921])
    assert.equal(
      smartTransition(null, null, 10000, 0, tail, { ...head, periodMs }).reason,
      "tempos too far apart",
    );
});
test("plain joins use the available trimmed edges without guessing a missing pulse", () => {
  for (const [edge, reason] of [
    [null, "analysis not ready"],
    [{ ...head, beatMs: null }, "no clear beat"],
    [{ ...head, confidence: 0.7 }, "no clear beat"],
    [{ ...head, periodMs: 600 }, "tempos too far apart"],
  ] as const) {
    const plan = smartTransition(null, null, 10000, -2, tail, edge);
    assert.deepEqual(
      [plan.reason, plan.audibleAtMs, plan.endMs, plan.fadeOutMs, plan.startFromMs],
      [reason, 8600, 9600, 1000, edge ? 400 : 0],
    );
  }
});
