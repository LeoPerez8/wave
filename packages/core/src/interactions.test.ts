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

describe("interaction counts", () => {
  test("an interaction is counted under its kind and the screen its touch began on", () => {
    const counter = createInteractionCounter();
    counter.showing("/albums");
    counter.touchStarted();
    counter.showing("/albums/album/[id]");
    counter.claim("scroll");
    counter.touchStarted();
    counter.claim("scroll");
    counter.touchStarted();
    counter.claim("scroll");
    assert.deepEqual(counter.take(), [
      { kind: "scroll", screen: "/albums/album/[id]", count: 2 },
      { kind: "scroll", screen: "/albums", count: 1 },
    ]);
    assert.deepEqual(counter.take(), []);
  });

  test("a touch nothing claimed is unknown, once its last chance to be claimed has passed", () => {
    const counter = createInteractionCounter();
    counter.touchStarted();
    counter.touchStarted();
    counter.claim("seek");
    assert.deepEqual(counter.take(), [
      { kind: "unknown", screen: "/", count: 1 },
      { kind: "seek", screen: "/", count: 1 },
    ]);
  });

  test("one touch counts once, however many kinds claim it", () => {
    const counter = createInteractionCounter();
    counter.touchStarted();
    counter.claim("menuAction");
    counter.claim("skip");
    counter.claim("seek");
    assert.deepEqual(counter.take(), [{ kind: "menuAction", screen: "/", count: 1 }]);
  });

  test("a touch a timed step came from is that step's alone, claimed before or after", () => {
    const counter = createInteractionCounter();
    counter.showing("/search");
    counter.touchStarted();
    counter.claim("menuAction");
    assert.equal(counter.timed().screen, "/search");
    counter.touchStarted();
    counter.timed();
    counter.claim("skip");
    assert.deepEqual(counter.take(), []);
  });

  test("typing and a control used without a touch count at once, beside the last touch", () => {
    const counter = createInteractionCounter();
    counter.showing("/search");
    counter.claim("playPause");
    counter.touchStarted();
    counter.count("typing");
    counter.count("typing");
    assert.deepEqual(counter.take(), [
      { kind: "typing", screen: "/search", count: 2 },
      { kind: "playPause", screen: "/search", count: 1 },
      { kind: "unknown", screen: "/search", count: 1 },
    ]);
  });

  test("Back takes only the touch the system took over, never an earlier tap or scroll", () => {
    const counter = createInteractionCounter();
    // The system's back gesture: a touch that began on Wave, taken over.
    counter.touchStarted();
    counter.touchTaken();
    counter.back();
    counter.timed();
    // The Back button, some time after a scroll and after a tap on nothing.
    counter.touchStarted();
    counter.touchTaken();
    counter.claim("scroll");
    counter.back();
    counter.timed();
    counter.touchStarted();
    counter.back();
    counter.timed();
    assert.deepEqual(counter.take(), [
      { kind: "scroll", screen: "/", count: 1 },
      { kind: "unknown", screen: "/", count: 1 },
    ]);
  });

  test("a timed step dropped unmeasured gives its touch back", () => {
    const counter = createInteractionCounter();
    counter.touchStarted();
    const hold = counter.timed();
    counter.untimed(hold);
    counter.claim("scroll");
    counter.touchStarted();
    const older = counter.timed();
    counter.touchStarted();
    counter.timed();
    counter.untimed(older);
    assert.deepEqual(counter.take(), [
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
          { kind: "unknown", screen: "/", count: 1 },
        ],
      }),
      "Speed since 14:02 (Wave 2.25.0-ti @ 460e39f): 3 taps; tab 1 first frame median 40 ms p90 40 ms, response median 20 ms p90 20 ms; push 2 first frame median 40 ms p90 40 ms, response median 20 ms p90 20 ms; slow 0, lost 0, hitches 0 (longest 0 ms); timed 3 of 10 interactions: push on /albums 2, tab on / 1; counted only 7: scroll on /artist/[id] 4, play or pause on Now Playing 2, unknown on / 1",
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
