import assert from "node:assert/strict";
import { after, test } from "node:test";

import { speedLogRig } from "./speedLogRig.ts";

// What the speed log may ask of the phone (#3390), held on the real modules.

const rig = await speedLogRig();
const { asked, pass, timing } = rig;
after(rig.restore);

/** Work that goes on in a scroll: a render on each frame, a block every second, a slow one now and then. */
const scrolled = async (seconds: number): Promise<void> => {
  for (let second = 0; second < seconds; second++) {
    // A flick every two seconds, each taken over by the list, so JS never hears a lift.
    if (second % 2 === 0) {
      rig.fingerDown();
      await pass(20);
      rig.takenOver();
    }
    for (let frame = 0; frame < 50; frame++) {
      await pass(16);
      rig.block("SongList", 4);
    }
    await pass(200);
    rig.block("SongList", second % 3 === 0 ? 140 : 60);
  }
};

test("a long scroll asks for no frame, no native call and no write until the finger rests", async () => {
  await pass(5000);
  rig.log.speedLine("info", "before the scroll");
  asked();
  await scrolled(25);
  assert.deepEqual(asked(), { native: {}, frames: 0, lines: [] });
  await pass(4000);
  const { native, lines } = asked();
  assert.equal(native.append, 1, "one batch");
  assert.equal(lines.filter((line) => line.includes("JS blocked 140 ms")).length, 9);
  assert.equal(lines.filter((line) => line.includes("JS blocked 60 ms")).length, 0);
});

test("a tap's transition writes nothing, and its frames stop with it", async () => {
  await pass(70_000);
  timing.timingRouteCommitted("/");
  await pass(100);
  asked();
  rig.fingerDown();
  await pass(40);
  rig.fingerUp();
  const id = timing.beginTiming("push", "/songs");
  await pass(200);
  timing.timingRouteCommitted("/songs");
  await pass(300);
  assert.deepEqual(asked().lines, []);
  timing.timingContent(id);
  timing.timingTransitionEnd(id);
  await pass(4000);
  assert.ok(asked().lines.some((line) => line.includes("Slow push to /songs")));
  await pass(5000);
  assert.deepEqual(asked(), { native: {}, frames: 0, lines: [] }, "nothing runs at rest");
});

test("a minute of trouble writes 20 lines at most, and the summary counts the rest", async () => {
  await pass(70_000);
  asked();
  for (let second = 0; second < 59; second++) {
    await pass(1000);
    rig.block("Home", 150);
  }
  await pass(3000);
  assert.equal(asked().lines.length, 20);
  rig.phone.appState("background");
  await pass(10);
  await rig.log.flushAppLog(true);
  const { lines } = asked();
  assert.match(
    lines.find((line) => line.includes("Speed lines dropped"))!,
    / 39 \(JS block 39\)$/,
  );
  assert.ok(lines.some((line) => line.includes("Short JS blocks since")));
});
