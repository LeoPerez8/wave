import assert from "node:assert/strict";
import test from "node:test";
import { soundDemand } from "./soundDemand.ts";

test("Fix Songs, playback, seed and overlapping candidates wake one background pass", () => {
  const turns: (() => void)[] = [];
  let wakes = 0;
  const stop = soundDemand.listen(
    (turn) => turns.push(turn),
    () => wakes++,
  );
  try {
    soundDemand.fix([{ path: "complete" }]);
    soundDemand.fix();
    soundDemand.videos(["playing"]);
    soundDemand.videos(["seed", "playing", "candidate", "candidate"]);
    assert.equal(wakes, 0);
    assert.equal(turns.length, 1);
    turns[0]!();
    assert.equal(wakes, 1);
    assert.deepEqual(soundDemand.take(), {
      songs: [],
      paths: ["complete"],
      videos: ["playing", "seed", "candidate"],
    });
    const playing = {
      videoId: "v",
      title: "Song",
      artists: ["Artist"],
      album: "",
      durationMs: 3000,
      artworkUrl: null,
      explicit: false,
    };
    soundDemand.streams([playing, playing]);
    soundDemand.videos(["v"]);
    assert.deepEqual(soundDemand.take(), { paths: [], videos: ["v"], songs: [playing] });
    soundDemand.fix();
    assert.equal(turns.length, 2);
    soundDemand.videos(Array.from({ length: 500 }, (_, i) => String(i)));
    const pending = soundDemand.take();
    assert.equal(pending.videos.length, 160);
    assert.equal(pending.videos.at(-1), "499");
    stop();
    turns[1]!();
    assert.equal(wakes, 1);
  } finally {
    stop();
  }
});
