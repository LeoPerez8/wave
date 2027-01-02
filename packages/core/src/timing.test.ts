import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  TIMING_BUDGETS,
  timingBudgetExceeded,
  slowTapLine,
  lateFramesLine,
  stuttered,
  slowScreenLine,
  speedSummaryLine,
  type TimingTap,
  TAP_BLOCKS_WAIT_MS,
  createSlowTapLines,
  lostTouchEndLine,
  longPressMenuLine,
  SLOW_RENDER_MS,
  timingSplit,
} from "./index.ts";

const tap: TimingTap = {
  kind: "push",
  from: "/library/albums",
  to: "/library/artist/12",
  responseMs: 100,
  firstFrameMs: 50,
  settledMs: 1300,
};

test("the summary says how many unknown touches a control felt (#3390)", () => {
  const line = speedSummaryLine({
    since: 0,
    version: "1",
    commit: "abc",
    taps: [],
    screens: [],
    interactions: [
      { kind: "unknown", screen: "/", count: 13, felt: 9 },
      { kind: "unknown", screen: "/songs", count: 2 },
    ],
  });
  assert.match(line ?? "", /unknown on \/songs 2; unknown that a control felt: 9 of 13 on \/$/);
});

describe("navigation timing budgets", () => {
  test("a push at or under either budget writes nothing; one millisecond over is slow", () => {
    assert.equal(timingBudgetExceeded(tap), false);
    assert.equal(slowTapLine(tap), null);
    assert.equal(slowTapLine({ ...tap, responseMs: 99, firstFrameMs: 49 }), null);
    assert.equal(timingBudgetExceeded({ ...tap, responseMs: 101 }), true);
    assert.equal(timingBudgetExceeded({ ...tap, firstFrameMs: 51 }), true);
    assert.equal(TIMING_BUDGETS.push.responseMs, 100);
    assert.equal(TIMING_BUDGETS.push.firstFrameMs, 50);
    assert.equal(TIMING_BUDGETS.screen.firstFrameMs, 50);
    assert.equal(TIMING_BUDGETS.readMs, 16);
  });
});

describe("all tap kinds", () => {
  const cases = [
    ["tab", "tab", "responseMs", 100],
    ["tab", "tab", "firstFrameMs", 50],
    ["push", "push", "responseMs", 100],
    ["push", "push", "firstFrameMs", 50],
    ["pop", "pop", "responseMs", 100],
    ["pop", "pop", "firstFrameMs", 50],
    ["nowPlayingOpen", "Now Playing open", "responseMs", 50],
    ["nowPlayingOpen", "Now Playing open", "firstFrameMs", 50],
    ["nowPlayingClose", "Now Playing close", "responseMs", 50],
    ["nowPlayingClose", "Now Playing close", "firstFrameMs", 50],
    ["queue", "Queue", "responseMs", 100],
    ["queue", "Queue", "firstFrameMs", 50],
    ["relatedOpen", "Related open", "firstFrameMs", 50],
    ["relatedClose", "Related close", "firstFrameMs", 50],
    ["choiceCard", "choice card", "responseMs", 100],
    ["artistLink", "artist link", "firstFrameMs", 200],
    ["albumLink", "album link", "firstFrameMs", 200],
    ["goToArtist", "Go to Artist", "firstFrameMs", 200],
  ] as const;
  for (const [kind, name, measure, budget] of cases) {
    test(`${name} ${measure}: under, at, over the budget`, () => {
      const fast = { ...tap, kind, responseMs: 0, firstFrameMs: 0 };
      assert.equal(slowTapLine({ ...fast, [measure]: budget - 1 }), null);
      assert.equal(slowTapLine({ ...fast, [measure]: budget }), null);
      const slow = { ...fast, [measure]: budget + 1 };
      assert.equal(timingBudgetExceeded(slow), true);
      const line = slowTapLine(slow)!;
      assert.ok(line.startsWith(`Slow ${name} to /library/artist/12 from /library/albums:`));
      assert.ok(line.includes("settled 1.3 s"));
      assert.ok(line.endsWith("meanwhile: none; longest JS block 0 ms"));
    });
  }
  test("slow taps name overlapping background work, offline and the longest JS block", () => {
    assert.equal(
      slowTapLine({
        ...tap,
        responseMs: 412,
        firstFrameMs: 655,
        background: ["scan", "import", "3 downloads", "Magic Queue batch"],
        offline: true,
        longestJsBlockMs: 380,
      }),
      "Slow push to /library/artist/12 from /library/albums: response 412 ms, first frame 655 ms, settled 1.3 s (budget 100 ms response / 50 ms first frame); meanwhile: scan, import, 3 downloads, Magic Queue batch; offline; longest JS block 380 ms",
    );
  });
});

describe("the first frame on screen (#1569)", () => {
  test("a tap seen on screen says so, with its JS frame as a second number", () => {
    assert.equal(
      slowTapLine({ ...tap, kind: "tab", to: "/", firstFrameMs: 627, jsFirstFrameMs: 377 }),
      "Slow tab to / from /library/albums: response 100 ms, first frame 627 ms on screen (JS 377 ms), settled 1.3 s (budget 100 ms response / 50 ms first frame); meanwhile: none; longest JS block 0 ms",
    );
  });
  test("the budget judges the frame on screen, not the JS frame", () => {
    assert.equal(timingBudgetExceeded({ kind: "tab", firstFrameMs: 80, jsFirstFrameMs: 30 }), true);
    assert.equal(
      timingBudgetExceeded({ kind: "tab", firstFrameMs: 40, jsFirstFrameMs: 70 }),
      false,
    );
  });
  test("a slow tap lists each render over 30 ms with its offset from the touch, in start order", () => {
    assert.equal(SLOW_RENDER_MS, 30);
    const line = slowTapLine({
      ...tap,
      firstFrameMs: 627,
      jsFirstFrameMs: 377,
      renders: [
        { name: "HomeSections", durationMs: 180.4, offsetMs: 21 },
        { name: "index", durationMs: 210, offsetMs: 7.6 },
      ],
    })!;
    assert.ok(
      line.endsWith(
        "longest JS block 0 ms; renders over 30 ms: index 210 ms at +8 ms, HomeSections 180 ms at +21 ms",
      ),
      line,
    );
    assert.ok(
      slowTapLine({ ...tap, firstFrameMs: 627, renders: [] })!.endsWith("longest JS block 0 ms"),
    );
  });
  test("a slow tab return separates render and commit costs and names changed props", () => {
    const line = slowTapLine({
      ...tap,
      kind: "tab",
      to: "/",
      firstFrameMs: 627,
      renders: [
        {
          name: "tab:index",
          durationMs: 55,
          renderMs: 37,
          commitMs: 18,
          cause: "options changed",
          offsetMs: 8,
        },
      ],
    })!;
    assert.ok(
      line.endsWith(
        "renders over 30 ms: tab:index render 37 ms + commit 18 ms at +8 ms (options changed)",
      ),
      line,
    );
  });
  test("a long-press menu whose veil the UI thread showed says how soon after the delay (#1611)", () => {
    const line = longPressMenuLine({
      from: "/library/songs",
      delayMs: 110,
      firstFrameMs: 90,
      veilMs: 12,
      frames: null,
    });
    assert.match(
      line,
      /then first frame 90 ms after it \(budget 100 ms\); veil 12 ms after the delay; meanwhile: none/,
    );
    assert.doesNotMatch(
      longPressMenuLine({ from: "/", delayMs: 110, firstFrameMs: 90, frames: null }),
      /veil/,
    );
  });
  test("a long-press menu opened while a navigation still settled names it (#1641)", () => {
    assert.match(
      longPressMenuLine({
        from: "/albums",
        delayMs: 500,
        firstFrameMs: 280,
        during: "push to /artist/12",
        frames: null,
      }),
      /\(budget 100 ms\); during push to \/artist\/12; meanwhile: none/,
    );
  });
  test("a long-press menu and a screen say their frame is on screen too", () => {
    assert.match(
      longPressMenuLine({
        from: "/library/songs",
        delayMs: 500,
        firstFrameMs: 140,
        jsFirstFrameMs: 110,
        frames: null,
        renders: [{ name: "Menu", durationMs: 45, offsetMs: 520 }],
      }),
      /then first frame 140 ms after it on screen \(JS 110 ms\) \(budget 100 ms\);.*; renders over 30 ms: Menu 45 ms at \+520 ms$/,
    );
    assert.equal(
      slowScreenLine({ route: "/", firstFrameMs: 627, jsFirstFrameMs: 377, contentMs: 300 }),
      "Slow screen /: first frame 627 ms on screen (JS 377 ms), content 300 ms (budget 50 ms / 400 ms); reads: none",
    );
  });
  test("the summary leads with the frame on screen and keeps the JS frame second", () => {
    const window = {
      since: new Date(2026, 9, 22, 14, 2).getTime(),
      version: "1",
      commit: "c",
      screens: [],
    };
    const all = speedSummaryLine({
      ...window,
      taps: [],
      measurements: [
        { kind: "tab", responseMs: 20, firstFrameMs: 600, jsFirstFrameMs: 300 },
        { kind: "tab", responseMs: 20, firstFrameMs: 400, jsFirstFrameMs: 200 },
      ],
    })!;
    assert.ok(
      all.includes(
        "tab 2 first frame median 500 ms p90 600 ms, JS first frame median 250 ms p90 300 ms, response median 20 ms p90 20 ms",
      ),
      all,
    );
    const some = speedSummaryLine({
      ...window,
      taps: [],
      measurements: [
        { kind: "tab", firstFrameMs: 600, jsFirstFrameMs: 300 },
        { kind: "tab", firstFrameMs: 100 },
      ],
    })!;
    assert.ok(
      some.includes(
        "tab 2 first frame (1 on screen) median 350 ms p90 600 ms, JS first frame median 200 ms p90 300 ms",
      ),
      some,
    );
  });
});

describe("screen content", () => {
  test("both screen budgets are strict and reads are optional", () => {
    const screen = { route: "/library/artist/12", firstFrameMs: 50, contentMs: 400 };
    assert.equal(slowScreenLine(screen), null);
    assert.equal(slowScreenLine({ ...screen, firstFrameMs: 49, contentMs: 399 }), null);
    assert.equal(
      slowScreenLine({ ...screen, firstFrameMs: 51 }),
      "Slow screen /library/artist/12: first frame 51 ms, content 400 ms (budget 50 ms / 400 ms); reads: none",
    );
    assert.equal(
      slowScreenLine({ ...screen, contentMs: 401 }),
      "Slow screen /library/artist/12: first frame 50 ms, content 401 ms (budget 50 ms / 400 ms); reads: none",
    );
    assert.equal(
      slowScreenLine({
        ...screen,
        contentMs: 1400,
        reads: [
          { operation: "artist", durationMs: 12 },
          { operation: "whole-Library songs", durationMs: 960 },
        ],
      }),
      "Slow screen /library/artist/12: first frame 50 ms, content 1.4 s (budget 50 ms / 400 ms); reads: artist 12 ms, whole-Library songs 960 ms",
    );
  });
});

describe("speed summaries", () => {
  const window = {
    since: new Date(2026, 9, 22, 14, 2).getTime(),
    version: "0.19.0-ti",
    commit: "460e39f",
    taps: [] as TimingTap[],
    screens: [],
  };
  test("no taps means no line", () => assert.equal(speedSummaryLine(window), null));
  test("one tap includes its kind and build", () =>
    assert.equal(
      speedSummaryLine({ ...window, taps: [tap] }),
      "Speed since 14:02 (Wave 0.19.0-ti @ 460e39f): 1 taps; push 1 first frame median 50 ms p90 50 ms, response median 100 ms p90 100 ms; slow 0, lost 0, hitches 0 (longest 0 ms)",
    ));
  test("odd and even medians and nearest rank p90 use the complete window", () => {
    const response = [10, 200, 30, 40, 50, 60, 70, 80, 90, 100];
    const taps = response.map((responseMs) => ({ ...tap, responseMs, firstFrameMs: responseMs }));
    const even = speedSummaryLine({ ...window, taps })!;
    assert.ok(even.includes("push 10 first frame median 65 ms p90 100 ms"));
    assert.ok(even.includes("slow 6"));
    assert.ok(
      speedSummaryLine({ ...window, taps: taps.slice(0, 3) })!.includes(
        "push 3 first frame median 30 ms p90 200 ms",
      ),
    );
  });
  test("screens and other timing tickets contribute without mixing tap kinds", () => {
    const line = speedSummaryLine({
      ...window,
      taps: [tap, { ...tap, kind: "tab", responseMs: 20 }],
      screens: [
        { route: "/a", firstFrameMs: 100, contentMs: 100, missedFrames: 2 },
        { route: "/a", firstFrameMs: 100, contentMs: 300, missedFrames: 5 },
      ],
      lostTaps: 1,
      hitches: [500, 1100],
    })!;
    assert.ok(
      line.includes(
        "tab 1 first frame median 50 ms p90 50 ms, response median 20 ms p90 20 ms; push 1 first frame median 50 ms p90 50 ms, response median 100 ms p90 100 ms",
      ),
    );
    assert.ok(line.includes("screen /a content median 200 ms p90 300 ms, missed frames 7"));
    assert.ok(line.endsWith("slow 0, lost 1, hitches 2 (longest 1.1 s)"));
  });
  test("Related open and close each report median and p90", () => {
    const line = speedSummaryLine({
      ...window,
      taps: [
        { ...tap, kind: "relatedOpen", responseMs: 25, firstFrameMs: 25 },
        { ...tap, kind: "relatedOpen", responseMs: 80, firstFrameMs: 80 },
        { ...tap, kind: "relatedClose", responseMs: 20, firstFrameMs: 20 },
      ],
    })!;
    assert.ok(line.includes("Related open 2 first frame median 53 ms p90 80 ms"));
    assert.ok(line.includes("Related close 1 first frame median 20 ms p90 20 ms"));
  });
  test("a milestone seen on only some taps says how many it measured", () => {
    const line = speedSummaryLine({
      ...window,
      measurements: [
        { kind: "push", responseMs: 30, firstFrameMs: 40 },
        { kind: "push", firstFrameMs: 60 },
        { kind: "choiceCard", responseMs: 30 },
        { kind: "goToArtist" },
      ],
    })!;
    assert.ok(
      line.includes(
        "push 2 first frame median 50 ms p90 60 ms, response (1 measured) median 30 ms p90 30 ms; ",
      ),
    );
    assert.ok(line.includes("; choice card 1 response median 30 ms p90 30 ms; "));
    assert.ok(line.includes("; Go to Artist 1 response not observed; "));
  });
});

test("timing durations use the log's rounding and switch units at one second", async () => {
  const { timingDuration } = await import("./index.ts");
  assert.equal(timingDuration(0), "0 ms");
  assert.equal(timingDuration(999), "999 ms");
  assert.equal(timingDuration(1000), "1.0 s");
  assert.equal(timingDuration(1450), "1.5 s");
});

describe("a slow tap's line waits for the JS blocks of its window (#1446)", () => {
  const slow: TimingTap = { ...tap, responseMs: 363, firstFrameMs: 400, settledMs: 500 };
  const setup = () => {
    const lines: string[] = [];
    const timers: (() => void)[] = [];
    const taps = createSlowTapLines({
      write: (line) => lines.push(line),
      later: (ms, run) => {
        assert.equal(ms, TAP_BLOCKS_WAIT_MS);
        timers.push(run);
      },
    });
    const run = () => {
      for (const timer of timers.splice(0)) timer();
    };
    return { taps, lines, run };
  };

  test("a block reported just after the tap settled is its longest", () => {
    const { taps, lines, run } = setup();
    // The tap began at 1000 and settled at 1500; the block it settled in is reported late.
    taps.settled(slow, 1000, 1500);
    assert.deepEqual(lines, []);
    taps.block(1290, 237);
    run();
    assert.equal(lines.length, 1);
    assert.match(lines[0]!, /longest JS block 237 ms$/);
  });

  test("blocks outside the window don't count, and the longest seen before settling stays", () => {
    const { taps, lines, run } = setup();
    taps.settled({ ...slow, longestJsBlockMs: 120 }, 1000, 1500);
    taps.block(800, 150); // Ended before the tap began.
    taps.block(1600, 400); // Began after it settled.
    taps.block(1100, 90);
    run();
    assert.match(lines[0]!, /longest JS block 120 ms$/);
  });

  test("a tap within budget writes nothing", () => {
    const { taps, lines, run } = setup();
    taps.settled(tap, 1000, 1300);
    taps.block(1100, 200);
    run();
    assert.deepEqual(lines, []);
  });

  test("leaving the screen writes the waiting lines at once, each once", () => {
    const { taps, lines, run } = setup();
    taps.settled(slow, 1000, 1500);
    taps.settled({ ...slow, to: "/" }, 2000, 2500);
    taps.block(2100, 300);
    taps.flush();
    assert.equal(lines.length, 2);
    assert.match(lines[0]!, /longest JS block 0 ms$/);
    assert.match(lines[1]!, /to \/ from .*longest JS block 300 ms$/);
    run();
    assert.equal(lines.length, 2);
  });
});

test("a Back press after a touch whose end went unheard says how old that touch was (#1488)", () => {
  assert.equal(
    lostTouchEndLine(5600),
    "Back pressed 5.6 s after a touch whose end Wave never heard: Back counts from itself",
  );
  assert.equal(
    lostTouchEndLine(420),
    "Back pressed 420 ms after a touch whose end Wave never heard: Back counts from itself",
  );
});

describe("a long-press menu's line (#1555)", () => {
  const menu = {
    from: "/library/songs",
    delayMs: 500,
    firstFrameMs: 64,
    background: [],
    offline: false,
    longestJsBlockMs: 0,
    frames: { count: 0, longestGapMs: 16 },
  };

  test("names the delay, the time after it to the menu's first frame, JS blocks and UI frames", () => {
    assert.equal(
      longPressMenuLine(menu),
      "Long-press menu on /library/songs: delay 500 ms, then first frame 64 ms after it (budget 100 ms); meanwhile: none; longest JS block 0 ms; UI frames missed 0 (longest gap 16 ms)",
    );
  });

  test("over budget it starts with Slow and says what held JS", () => {
    assert.equal(
      longPressMenuLine({
        ...menu,
        from: "Now Playing",
        delayMs: 300,
        firstFrameMs: 412,
        background: ["Home mix inputs"],
        offline: true,
        longestJsBlockMs: 180,
        frames: { count: 9, longestGapMs: 120 },
      }),
      "Slow long-press menu on Now Playing: delay 300 ms, then first frame 412 ms after it (budget 100 ms); meanwhile: Home mix inputs; offline; longest JS block 180 ms; UI frames missed 9 (longest gap 120 ms)",
    );
  });

  test("UI frames the native side never answered for are unmeasured, not zero", () => {
    assert.match(longPressMenuLine({ ...menu, frames: null }), /; UI frames not measured$/);
  });

  test("at the budget is on time", () => {
    assert.match(
      longPressMenuLine({ ...menu, firstFrameMs: TIMING_BUDGETS.longPressMenu.firstFrameMs }),
      /^Long-press menu/,
    );
  });
});

describe("a navigation counted from the lift (#1600)", () => {
  test("a tap's split: held from down to lift, JS waited from lift to press, dispatch from the lift", () => {
    assert.deepEqual(timingSplit({ downAt: 1000, liftAt: 1096, pressAt: 1137, dispatchAt: 1149 }), {
      zeroAt: 1096,
      zero: "lift",
      heldMs: 96,
      waitedMs: 41,
      dispatchMs: 53,
    });
  });
  test("no dispatch heard leaves it out; a dispatch before the press is another step's", () => {
    assert.deepEqual(timingSplit({ downAt: 1000, liftAt: 1096, pressAt: 1137 }), {
      zeroAt: 1096,
      zero: "lift",
      heldMs: 96,
      waitedMs: 41,
    });
    assert.equal(
      timingSplit({ downAt: 1000, liftAt: 1096, pressAt: 1137, dispatchAt: 1100 }).dispatchMs,
      undefined,
    );
  });
  test("without a lift heard, the step counts from its touch; without a touch, from its press", () => {
    assert.deepEqual(timingSplit({ downAt: 1000, pressAt: 1137, dispatchAt: 1140 }), {
      zeroAt: 1000,
      zero: "touch",
      dispatchMs: 140,
    });
    assert.deepEqual(timingSplit({ downAt: 1137, pressAt: 1137 }), { zeroAt: 1137, zero: "press" });
  });
  test("a lift outside the touch (before its down, or not a finite time) is not heard", () => {
    for (const liftAt of [990, Number.NaN, Number.POSITIVE_INFINITY])
      assert.equal(timingSplit({ downAt: 1000, liftAt, pressAt: 1137 }).zero, "touch");
  });
  test("a step begun before the lift, with the finger down, counts from its press and keeps the hold", () => {
    assert.deepEqual(timingSplit({ downAt: 1000, liftAt: 1200, pressAt: 1040, dispatchAt: 1050 }), {
      zeroAt: 1040,
      zero: "press",
      heldMs: 200,
      dispatchMs: 10,
    });
  });
  test("budgets judge milestones from the lift: the hold is shown, not charged", () => {
    const fromDown = timingSplit({ downAt: 0, pressAt: 150 });
    const fromLift = timingSplit({ downAt: 0, liftAt: 120, pressAt: 150 });
    const responseAt = 210;
    assert.equal(
      timingBudgetExceeded({ kind: "push", responseMs: responseAt - fromDown.zeroAt }),
      true,
    );
    assert.equal(
      timingBudgetExceeded({ kind: "push", responseMs: responseAt - fromLift.zeroAt }),
      false,
    );
  });
  test("the line opens with the hold, JS's wait and the dispatch, and says its zero", () => {
    assert.equal(
      slowTapLine({
        ...tap,
        kind: "push",
        to: "/settings",
        from: "/",
        heldMs: 96,
        waitedMs: 41,
        dispatchMs: 53,
        zero: "lift",
        responseMs: 412,
        firstFrameMs: 655,
        jsFirstFrameMs: 430,
        renders: [{ name: "settings", durationMs: 146, offsetMs: 197 }],
      }),
      "Slow push to /settings from /: held 96 ms, JS waited 41 ms, dispatch +53 ms, response 412 ms, first frame 655 ms on screen (JS 430 ms), settled 1.3 s (budget 100 ms response / 50 ms first frame, from the lift); meanwhile: none; longest JS block 0 ms; renders over 30 ms: settings 146 ms at +197 ms",
    );
  });
  test("a swipe keeps its numbers from the touch and adds them from the finger's lift", () => {
    const swipe = {
      ...tap,
      kind: "queue",
      from: "Now Playing",
      to: "Queue",
      zero: "touch",
      responseMs: 320,
      firstFrameMs: 361,
    } as const;
    const before = slowTapLine(swipe)!;
    assert.equal(
      slowTapLine({ ...swipe, fingerLiftMs: 312 }),
      `${before}; from the finger's lift at +312 ms: response 8 ms, first frame 49 ms`,
    );
    assert.equal(
      slowTapLine({ ...swipe, zero: "lift", fingerLiftMs: 0 })!.includes("finger"),
      false,
    );
  });
  test("a line without a lift names its zero and leaves out what it didn't hear", () => {
    const line = slowTapLine({ ...tap, kind: "pop", to: "Back", responseMs: 120, zero: "press" })!;
    assert.ok(
      line.startsWith(
        "Slow pop to Back from /library/albums: response 120 ms, first frame 50 ms, settled 1.3 s (budget 100 ms response / 50 ms first frame, from the press);",
      ),
      line,
    );
    assert.match(
      slowTapLine({ ...tap, responseMs: 120, zero: "touch", dispatchMs: 3 })!,
      /from \/library\/albums: dispatch \+3 ms, response 120 ms, .*, from the touch\);/,
    );
  });
});

describe("a transition's late frames (#3390)", () => {
  const push = { kind: "push", to: "/settings" } as const;
  test("both threads share one line, and a smooth one is left out", () => {
    const JS = { count: 5, longestGapMs: 120 };
    const UI = { count: 3, longestGapMs: 60, motion: { count: 1, longestGapMs: 20 } };
    assert.equal(
      lateFramesLine(push, { JS, UI }),
      "Push to /settings missed 5 frames (longest gap 120 ms; JS), 3 frames (longest gap 60 ms; UI); its motion missed 1 (longest gap 20 ms)",
    );
    assert.equal(
      lateFramesLine(push, {
        JS: { count: 0, longestGapMs: 8 },
        UI: { count: 3, longestGapMs: 60 },
      }),
      "Push to /settings missed 3 frames (longest gap 60 ms; UI)",
    );
    assert.equal(lateFramesLine(push, { JS: { count: 0, longestGapMs: 8 } }), null);
  });
  test("only a gap of 100 ms on either thread is a stutter", () => {
    assert.equal(stuttered({ JS: { count: 9, longestGapMs: 99 } }), false);
    assert.equal(stuttered({ UI: { count: 1, longestGapMs: 100 } }), true);
    assert.equal(stuttered({}), false);
  });
});
