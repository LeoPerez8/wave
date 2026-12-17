import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  BEAT_OFFSET,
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
