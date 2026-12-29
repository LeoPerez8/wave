import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { createInteractionCounter, interactionScreen, speedSummaryLine } from "./index.ts";

const window = {
  since: new Date(2026, 9, 22, 14, 2).getTime(),
  version: "2.25.0-ti",
  commit: "460e39f",
  taps: [],
  screens: [],
};

const setup = () => {
  let now = 0;
  const counter = createInteractionCounter(() => now);
  return {
    counter,
    wait: (ms: number) => void (now += ms),
    /** The totals once Wave left the screen, when no touch stays open. */
    total: () => {
      counter.left();
      return counter.take();
    },
  };
};

describe("interaction counts", () => {
  test("an interaction is counted under its kind and the screen its touch began on", () => {
    const { counter, total } = setup();
    counter.showing("/albums");
    counter.touchStarted(100, 200);
    counter.showing("/albums/album/[id]");
    counter.claim("scroll");
    counter.touchStarted(100, 200);
    counter.claim("scroll");
    counter.touchStarted(100, 200);
    counter.claim("scroll");
    assert.deepEqual(total(), [
      { kind: "scroll", screen: "/albums/album/[id]", count: 2 },
      { kind: "scroll", screen: "/albums", count: 1 },
    ]);
    assert.deepEqual(total(), []);
  });

  test("a touch nothing claimed is unknown, once its last chance to be claimed has passed", () => {
    const { counter, total } = setup();
    counter.touchStarted(100, 200);
    counter.touchStarted(100, 200);
    counter.claim("seek");
    assert.deepEqual(total(), [
      { kind: "unknown", screen: "/", count: 1 },
      { kind: "seek", screen: "/", count: 1 },
    ]);
  });

  test("one touch counts once, however many kinds claim it", () => {
    const { counter, total } = setup();
    counter.touchStarted(100, 200);
    counter.claim("menuAction");
    counter.claim("skip");
    counter.claim("seek");
    assert.deepEqual(total(), [{ kind: "menuAction", screen: "/", count: 1 }]);
  });

  test("a touch a timed step came from is that step's alone, claimed before or after", () => {
    const { counter, total } = setup();
    counter.showing("/search");
    counter.touchStarted(100, 200);
    counter.claim("menuAction");
    assert.equal(counter.timed().screen, "/search");
    counter.touchStarted(100, 200);
    counter.timed();
    counter.claim("skip");
    assert.deepEqual(total(), []);
  });

  test("typing and a control used without a touch count at once, beside the last touch", () => {
    const { counter, total } = setup();
    counter.showing("/search");
    counter.claim("playPause");
    counter.touchStarted(100, 200);
    counter.count("typing");
    counter.count("typing");
    assert.deepEqual(total(), [
      { kind: "typing", screen: "/search", count: 2 },
      { kind: "playPause", screen: "/search", count: 1 },
      { kind: "unknown", screen: "/search", count: 1 },
    ]);
  });

  test("Back takes only the touch the system took over, never an earlier tap or scroll", () => {
    const { counter, total } = setup();
    // The system's back gesture: a touch that began on Wave, taken over.
    counter.touchStarted(100, 200);
    counter.touchTaken();
    counter.back();
    counter.timed();
    // The Back button, some time after a scroll and after a tap on nothing.
    counter.touchStarted(100, 200);
    counter.touchTaken();
    counter.claim("scroll");
    counter.back();
    counter.timed();
    counter.touchStarted(100, 200);
    counter.back();
    counter.timed();
    assert.deepEqual(total(), [
      { kind: "scroll", screen: "/", count: 1 },
      { kind: "unknown", screen: "/", count: 1 },
    ]);
  });

  test("Back leaves a touch taken over long before it to be counted", () => {
    const { counter, wait, total } = setup();
    counter.touchStarted(100, 200);
    counter.touchTaken();
    wait(300);
    counter.back();
    assert.deepEqual(counter.timed(), { touch: null, screen: "/" });
    assert.deepEqual(total(), [{ kind: "drag", screen: "/", count: 1 }]);
  });

  test("an unclaimed touch taken over, or lifted away from its start, is a drag", () => {
    const { counter, wait, total } = setup();
    counter.touchStarted(100, 200);
    counter.touchTaken();
    wait(1000);
    counter.touchStarted(100, 200);
    counter.touchLifted(106, 207);
    counter.touchStarted(100, 200);
    counter.touchLifted(105, 205);
    // A swipe or a scroll that says what it was keeps its kind.
    counter.touchStarted(100, 200);
    counter.touchLifted(300, 200);
    counter.claim("swipe");
    assert.deepEqual(total(), [
      { kind: "drag", screen: "/", count: 2 },
      { kind: "unknown", screen: "/", count: 1 },
      { kind: "swipe", screen: "/", count: 1 },
    ]);
  });

  test("a lifted touch closes after its grace, and one taken over stays open", () => {
    const { counter, wait, total } = setup();
    counter.touchStarted(100, 200);
    counter.touchLifted(100, 200);
    wait(299);
    counter.claim("songTap");
    wait(1);
    // A screen reader's actions, each its own interaction.
    counter.claim("playPause");
    counter.claim("playPause");
    counter.touchStarted(100, 200);
    counter.touchTaken();
    wait(5000);
    counter.claim("swipe");
    counter.touchStarted(100, 200);
    counter.touchLifted(100, 200);
    wait(300);
    assert.equal(counter.timed().touch, null);
    assert.deepEqual(total(), [
      { kind: "playPause", screen: "/", count: 2 },
      { kind: "songTap", screen: "/", count: 1 },
      { kind: "swipe", screen: "/", count: 1 },
      { kind: "unknown", screen: "/", count: 1 },
    ]);
  });

  test("the touch the system took over as Wave left the screen isn't counted", () => {
    const { counter, wait, total } = setup();
    counter.touchStarted(100, 200);
    counter.touchTaken();
    wait(299);
    assert.deepEqual(total(), []);
    counter.touchStarted(100, 200);
    counter.touchTaken();
    counter.claim("scroll");
    assert.deepEqual(total(), [{ kind: "scroll", screen: "/", count: 1 }]);
    counter.touchStarted(100, 200);
    counter.touchTaken();
    wait(300);
    assert.deepEqual(total(), [{ kind: "drag", screen: "/", count: 1 }]);
  });

  test("a touch open as the totals are taken counts once, in the next ones", () => {
    const { counter, total } = setup();
    counter.touchStarted(100, 200);
    assert.deepEqual(counter.take(), []);
    counter.claim("seek");
    assert.deepEqual(total(), [{ kind: "seek", screen: "/", count: 1 }]);
  });

  test("a timed step dropped unmeasured gives its touch back", () => {
    const { counter, total } = setup();
    counter.touchStarted(100, 200);
    const hold = counter.timed();
    counter.untimed(hold);
    counter.claim("scroll");
    counter.touchStarted(100, 200);
    const older = counter.timed();
    counter.touchStarted(100, 200);
    counter.timed();
    counter.untimed(older);
    assert.deepEqual(total(), [
      { kind: "scroll", screen: "/", count: 1 },
      { kind: "unknown", screen: "/", count: 1 },
    ]);
  });

  test("a screen is its route's pattern, with no id or group", () => {
    assert.equal(interactionScreen([]), "/");
    assert.equal(interactionScreen(["(tabs)"]), "/");
    assert.equal(
      interactionScreen(["(tabs)", "albums", "artist", "[id]", "songs"]),
      "/albums/artist/[id]/songs",
    );
  });
});

describe("interactions in the speed summary", () => {
  test("a drag claimed by another interaction cannot supply a missing reading", () => {
    const counter = createInteractionCounter(() => 0);
    counter.touchStarted(0, 0);
    counter.claim("swipe");
    assert.equal(counter.claimScroll(1), false);
    counter.touchStarted(0, 0);
    counter.claimScroll(2);
    counter.timed();
    counter.touchStarted(0, 0);
    counter.claimScroll(3);
    counter.left();
    assert.deepEqual(
      counter.take([
        { id: 1, lostMsPerSecond: 0 },
        { id: 2, lostMsPerSecond: 0 },
      ]),
      [
        { kind: "swipe", screen: "/", count: 1 },
        { kind: "scroll", screen: "/", count: 1 },
      ],
    );
  });

  test("only measured scrolls move from counted to timed, once per screen", () => {
    const counter = createInteractionCounter(() => 0);
    counter.showing("/artist/[id]");
    counter.claimScroll(1);
    counter.claimScroll(2);
    counter.claimScroll(3);
    counter.showing("/");
    counter.claimScroll(4);
    const line = speedSummaryLine({
      ...window,
      interactions: counter.take([
        { id: 1, lostMsPerSecond: 0 },
        { id: 2, lostMsPerSecond: 20 },
        { id: 4, lostMsPerSecond: 5 },
      ]),
    });
    assert.ok(
      line?.includes(
        "scroll on /artist/[id] 2 median 10 ms/s p90 20 ms/s; scroll on / 1 median 5 ms/s p90 5 ms/s",
      ),
    );
    assert.ok(
      line?.endsWith(
        "timed 3 of 4 interactions: scroll on /artist/[id] 2, scroll on / 1; counted only 1: scroll on /artist/[id] 1",
      ),
    );
  });

  test("timed and counted-only kinds are told apart, each with its screens", () => {
    assert.equal(
      speedSummaryLine({
        ...window,
        measurements: [
          { kind: "push", screen: "/albums", responseMs: 20, firstFrameMs: 40 },
          { kind: "push", screen: "/albums", responseMs: 20, firstFrameMs: 40 },
          { kind: "tab", screen: "/", responseMs: 20, firstFrameMs: 40 },
        ],
        interactions: [
          { kind: "scroll", screen: "/artist/[id]", count: 4 },
          { kind: "playPause", screen: "Now Playing", count: 2 },
          { kind: "songTap", screen: "/", count: 1 },
        ],
      }),
      "Speed since 14:02 (Wave 2.25.0-ti @ 460e39f): 3 taps; tab 1 first frame median 40 ms p90 40 ms, response median 20 ms p90 20 ms; push 2 first frame median 40 ms p90 40 ms, response median 20 ms p90 20 ms; slow 0, lost 0, hitches 0 (longest 0 ms); timed 3 of 10 interactions: push on /albums 2, tab on / 1; counted only 7: scroll on /artist/[id] 4, play or pause on Now Playing 2, song tap on / 1",
    );
  });

  test("a window of counted-only interactions still has its line", () => {
    assert.equal(
      speedSummaryLine({
        ...window,
        interactions: [{ kind: "scroll", screen: "/", count: 3 }],
      }),
      "Speed since 14:02 (Wave 2.25.0-ti @ 460e39f): 0 taps; slow 0, lost 0, hitches 0 (longest 0 ms); timed 0 of 3 interactions; counted only 3: scroll on / 3",
    );
    assert.equal(speedSummaryLine({ ...window, interactions: [] }), null);
  });

  test("a window whose every interaction was timed says so", () => {
    const line = speedSummaryLine({
      ...window,
      measurements: [{ kind: "tab", screen: "/", firstFrameMs: 40 }],
      interactions: [],
    })!;
    assert.ok(line.endsWith("; timed 1 of 1 interactions: tab on / 1"), line);
  });
});
