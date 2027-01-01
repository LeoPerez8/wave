import assert from "node:assert/strict";
import { test } from "node:test";
import { assessInteractions as assessInteractionsForTest } from "../../packages/core/src/index.ts";
import {
  windowFromSteps,
  compareRuns,
  resolveAttempts,
  type TraceWindow,
} from "./interactionRuns.ts";

test("join overlapping actions by frame token, never the next available frame", () => {
  const window: TraceWindow = {
    run: "1",
    action: "tab",
    intended: 4,
    events: [
      { id: "a", inputMs: 1, readyMs: 15, token: "17" },
      { id: "b", inputMs: 7, readyMs: 10, token: "13" },
      { id: "c", inputMs: 11, outcome: "cancelled" },
      { id: "d", inputMs: 12, readyMs: 13, token: "19" },
    ],
    frames: [
      { token: "13", presentedMs: 12, deadlineMs: 12 },
      { token: "17", presentedMs: 20, deadlineMs: 19 },
    ],
  };
  const result = resolveAttempts(window);
  assert.deepEqual(
    result.map((x) => (x.outcome === "presented" ? x.presentedMs : x.outcome)),
    [20, 12, "cancelled", "missing"],
  );
});

test("paired windows require the full plan, matching workloads and three distinct runs", () => {
  const windows = Array.from({ length: 3 }, (_window, run) => ({
    run: String(run),
    action: "tab",
    intended: 400,
    events: Array.from({ length: 400 }, (_, i) => ({
      id: String(i),
      inputMs: i * 50,
      readyMs: i * 50 + 1,
      token: String(i),
    })),
    frames: Array.from({ length: 400 }, (_, i) => ({
      token: String(i),
      presentedMs: i * 50 + 10,
      deadlineMs: i * 50 + 11,
    })),
  }));
  const before = {
    build: "81f87e636",
    device: "weak",
    hz: 60,
    fixture: "reference",
    load: "quiet",
    windows,
  };
  const after = { ...before, build: "candidate" };
  const plan = { tab: "warm" } as const;
  assert.equal(compareRuns(plan, before, after).pass, true);
  const neutral = compareRuns(plan, before, after).rows[0]!;
  assert.equal(neutral.pairedMedians?.medianDeltaMs, 0);
  assert.deepEqual(neutral.sampleCounts, { ticketMinimum: true, coreMinimum: true });
  const varied = {
    ...before,
    windows: windows.map((window, index) => ({
      ...window,
      frames: window.frames.map((frame) => ({ ...frame, presentedMs: frame.presentedMs + index })),
    })),
  };
  const flipped = { ...after, windows: [...windows].reverse() };
  const effects = compareRuns(plan, varied, flipped).rows[0]!.pairedMedians;
  assert.deepEqual(effects?.controlRangeMs, [10, 12]);
  assert.deepEqual(
    effects?.paired.map((row) => row.deltaMs),
    [0, -1, -2],
  );
  assert.equal(effects?.medianDeltaMs, -1);
  assert.equal(
    compareRuns(plan, before, { ...after, fixture: "different" }).rows[0]!.pairedMedians,
    null,
  );
  const few = {
    ...before,
    windows: windows.map((w) => ({
      ...w,
      intended: 50,
      events: w.events.slice(0, 50),
      frames: w.frames.slice(0, 50),
    })),
  };
  const small = compareRuns(plan, few, { ...few, build: "small" }).rows[0]!;
  assert.deepEqual(small.sampleCounts, { ticketMinimum: true, coreMinimum: false });
  assert.equal(small.pass, false);
  assert.equal(
    compareRuns(plan, before, {
      ...after,
      windows: windows.map((w) => ({
        ...w,
        frames: w.frames.map((f, i) => (i < 4 ? { ...f, deadlineMs: 0 } : f)),
      })),
    }).pass,
    false,
    "exactly 1% late is outside #2254",
  );
  assert.equal(compareRuns({ ...plan, menu: "warm" }, before, after).pass, false);
  assert.equal(compareRuns(plan, before, { ...after, windows: windows.slice(1) }).pass, false);
  assert.equal(compareRuns(plan, before, { ...after, fixture: "10000" }).pass, false);
  assert.equal(
    compareRuns(plan, before, { ...after, windows: windows.map((w) => ({ ...w, run: "1" })) }).pass,
    false,
  );
  assert.equal(
    compareRuns(plan, before, {
      ...after,
      windows: windows.map((w) => ({
        ...w,
        frames: w.frames.map((f) => ({ ...f, deadlineMs: 0 })),
      })),
    }).pass,
    false,
  );
});

test("a burst needs every touch and an exact lift for its last tap, even when earlier tabs settled", () => {
  const burst = {
    scenario: "rapid-tabs",
    flushComplete: true,
    touchAt: 70,
    completeBurst: true,
    nativeLift: { downMs: 70, liftMs: 75, handlerMs: 78 },
    interactionMarks: [10, 75].map((inputMs) =>
      JSON.stringify({
        id: inputMs,
        kind: "tab",
        inputMs,
        origin: "lift",
        outcome: "settled",
        contentMs: 80,
        drawMs: 90,
      }),
    ),
    displayFrames: [{ token: "a", atMs: 95, completedMs: 90, deadlineMs: 96 }],
  };
  const resolve = (s: typeof burst) => resolveAttempts(windowFromSteps("one", "tab", [s]))[0];
  assert.equal(resolve(burst)?.outcome, "presented");
  assert.equal(resolve({ ...burst, completeBurst: false })?.outcome, "missing");
  assert.equal(
    resolve({ ...burst, interactionMarks: burst.interactionMarks.slice(0, 1) })?.outcome,
    "missing",
  );
  assert.equal(
    resolve({ ...burst, nativeLift: { ...burst.nativeLift, downMs: 69 } })?.outcome,
    "missing",
  );
});

test("only a traced lift from the same touch repairs a fallback origin", () => {
  const step = {
    flushComplete: true,
    touchAt: 5,
    singleTap: true,
    interactionMarks: [
      JSON.stringify({
        kind: "queue",
        id: 2,
        origin: "fallback",
        outcome: "settled",
        inputMs: 12,
        contentMs: 20,
        drawMs: 22,
      }),
    ],
    displayFrames: [{ token: "f", atMs: 30, completedMs: 22, deadlineMs: 25 }],
  };
  const lift = { downMs: 5, liftMs: 8, handlerMs: 9 };
  const check = (input?: typeof lift) =>
    resolveAttempts(windowFromSteps("one", "queue", [{ ...step, nativeLift: input }]))[0];
  assert.equal(check()?.outcome, "missing");
  assert.equal(check({ ...lift, downMs: 2 })?.outcome, "missing");
  assert.equal(check({ ...lift, liftMs: 23, handlerMs: 25 })?.outcome, "missing");
  assert.deepEqual(check(lift), {
    id: "0:2",
    inputMs: 8,
    readyMs: 20,
    outcome: "presented",
    clock: "native",
    presentedMs: 30,
  });
});

test("a late content callback cannot take credit for an earlier draw", () => {
  const frames = [{ token: "f", atMs: 30, completedMs: 22, deadlineMs: 25 }];
  const stamp = {
    id: 2,
    kind: "tab",
    origin: "lift",
    outcome: "settled",
    inputMs: 5,
    contentMs: 21,
    drawMs: 22,
  };
  const step = {
    flushComplete: true,
    displayFrames: frames,
    interactionMarks: [JSON.stringify(stamp)],
  };
  const resolve = (contentMs: number, drawMs = stamp.drawMs) =>
    resolveAttempts(
      windowFromSteps("one", "tab", [
        { ...step, interactionMarks: [JSON.stringify({ ...stamp, contentMs, drawMs })] },
      ]),
    );
  assert.deepEqual(resolve(21), [
    { id: "0:2", inputMs: 5, readyMs: 21, outcome: "presented", clock: "native", presentedMs: 30 },
  ]);
  assert.equal(assessInteractionsForTest(resolve(23)).measured, 0);
  // Back in #3417 had ready content but no exact completion for its draw.
  assert.equal(assessInteractionsForTest(resolve(21, 21.999999)).measured, 0);
  assert.equal(resolveAttempts(windowFromSteps("one", "tab", [{}]))[0]?.outcome, "missing");
});
