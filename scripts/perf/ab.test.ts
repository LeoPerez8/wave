import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  callOf,
  compareArms,
  formatComparisonTable,
  idleLine,
  mannWhitney,
  notIdleSteps,
  sampleOf,
  spread,
  type ArmStep,
} from "./ab.ts";
import type { StepRecord } from "./metrics.ts";

const step = (over: Partial<StepRecord> & { interactionMarks?: string[] }): StepRecord =>
  ({
    type: "step",
    run: "r",
    scenario: "tab-switch",
    variant: "idle",
    measure: "tab",
    iteration: 0,
    index: 0,
    responseMs: 100,
    firstFrameMs: 40,
    frames: { deadlineMissed: 1 },
    frameWork: { frames: 10, uiMs: 20, renderMs: 30, maxFrameMs: 9 },
    threadWork: { uiMs: 10, renderMs: 5, jsMs: 3, processMs: 20 },
    ...over,
  }) as unknown as StepRecord;

describe("spread", () => {
  it("gives the median, the middle half and the extremes", () => {
    assert.deepEqual(spread([5, 1, 3, 2, 4]), { n: 5, median: 3, p25: 2, p75: 4, min: 1, max: 5 });
    assert.equal(spread([]), null);
  });
});

describe("mannWhitney", () => {
  it("finds two clearly apart samples different and two alike ones not", () => {
    const a = [8, 8.5, 9, 7.5, 8.2, 8.1, 7.9, 8.4];
    const b = [14, 13.5, 14.2, 15, 13.8, 14.1, 13.9, 14.4];
    assert.ok(mannWhitney(a, b) < 0.01);
    assert.ok(mannWhitney(a, [...a].reverse()) > 0.5);
  });

  it("copes with every value tied", () => {
    assert.equal(mannWhitney([1, 1, 1], [1, 1, 1]), 1);
  });
});

describe("callOf", () => {
  const s = (median: number, n = 10) => ({
    n,
    median,
    p25: median,
    p75: median,
    min: median,
    max: median,
  });

  it("calls an 8 to 14 ms rise slower, long before a frame is missed", () => {
    assert.equal(callOf(s(8), s(14), 0.001), "B slower");
    assert.equal(callOf(s(14), s(8), 0.001), "B faster");
  });

  it("makes no call on a difference the test doesn't find, or too small to matter", () => {
    assert.equal(callOf(s(8), s(14), 0.2), "no difference");
    assert.equal(callOf(s(100), s(103), 0.001), "no difference");
  });

  it("makes no call on fewer than five samples a side", () => {
    assert.equal(callOf(s(8, 4), s(14), 0.001), "too few");
  });
});

describe("sampleOf", () => {
  it("takes first content from a settled interaction mark, after the hold delay", () => {
    const mark = JSON.stringify({ outcome: "settled", inputMs: 1000, contentMs: 1043 });
    assert.equal(sampleOf(step({ interactionMarks: [mark] })).firstContentMs, 43);
  });

  it("falls back to the expected mark, then to the first frame", () => {
    assert.equal(sampleOf(step({})).firstContentMs, 100);
    assert.equal(sampleOf(step({ responseMs: null })).firstContentMs, 40);
  });
});

describe("sampleOf on the new screen's frame", () => {
  it("takes when the settled interaction's own screen was drawn, not the first frame of any kind", () => {
    const mark = JSON.stringify({
      outcome: "settled",
      inputMs: 1000,
      contentMs: 1120,
      drawMs: 1151,
    });
    const sample = sampleOf(step({ firstFrameMs: 40, interactionMarks: [mark] }));
    assert.equal(sample.screenDrawnMs, 151);
    assert.equal(sample.firstContentMs, 120);
  });

  it("is null, never the first frame, when the mark has no drawn time", () => {
    const mark = JSON.stringify({ outcome: "settled", inputMs: 1000, contentMs: 1120 });
    assert.equal(sampleOf(step({ interactionMarks: [mark] })).screenDrawnMs, null);
    assert.equal(sampleOf(step({})).screenDrawnMs, null);
  });
});

describe("compareArms", () => {
  const arm = (ui: number, busy = false): ArmStep[] =>
    Array.from({ length: 6 }, (_, i) => ({
      step: step({ threadWork: { uiMs: ui + i * 0.1, renderMs: 5, jsMs: 3, processMs: 20 } }),
      busy,
    }));

  it("calls each thread's work per interaction", () => {
    const [row] = compareArms(arm(8), arm(14));
    assert.equal(row?.interaction, "tab-switch/tab");
    const ui = row?.metrics.find((m) => m.metric === "uiMs");
    assert.equal(ui?.call, "B slower");
    assert.equal(ui?.deltaMs, 6);
    assert.equal(ui?.deltaPercent, 72.3);
    assert.equal(row?.metrics.find((m) => m.metric === "renderMs")?.call, "no difference");
    assert.equal(row?.metrics.find((m) => m.metric === "frameUiMs")?.a?.median, 20);
  });

  it("leaves out steps from a busy PC unless asked to keep them", () => {
    const b = [...arm(14), ...arm(40, true)];
    const ui = (rows: ReturnType<typeof compareArms>) =>
      rows[0]?.metrics.find((m) => m.metric === "uiMs")?.b?.n;
    assert.equal(ui(compareArms(arm(8), b)), 6);
    assert.equal(ui(compareArms(arm(8), b, true)), 12);
  });

  it("leaves out a step whose touch came before Wave went idle, busy or not", () => {
    const notIdle = (s: ArmStep): ArmStep => ({
      ...s,
      step: { ...s.step, quiet: { reached: false, waitedMs: 30000, msPerS: 800, idle: null } },
    });
    const b = [...arm(14), ...arm(40).map(notIdle)];
    const rows = compareArms(arm(8), b, true);
    assert.equal(rows[0]?.metrics.find((m) => m.metric === "uiMs")?.b?.n, 6);
    assert.equal(rows[0]?.metrics.find((m) => m.metric === "frameUiMs")?.b?.n, 6);
  });
});

describe("compareArms on first content", () => {
  // 1.70.0 marks no interaction, main does (#2258): its first content was its first frame, main's
  // the mark's content, 30 ms later on the same frames.
  it("compares both arms by the first frame when one has no content mark", () => {
    const mark = JSON.stringify({ outcome: "settled", inputMs: 1000, contentMs: 1098 });
    const arm = (marks: string[] | undefined): ArmStep[] =>
      Array.from({ length: 6 }, (_, i) => ({
        step: step({ responseMs: null, firstFrameMs: 40 + i, interactionMarks: marks }),
        busy: false,
      }));
    const rows = compareArms(arm(undefined), arm([mark]));
    const content = rows[0]?.metrics.find((m) => m.metric === "firstContentMs");
    assert.equal(content?.b?.median, 42.5);
    assert.equal(content?.call, "no difference");
    assert.match(
      formatComparisonTable(rows, { a: "1.70.0", b: "main" }),
      /\| tab-switch\/tab \| Tap to first frame \(an arm marks no content\) \|/,
    );
  });

  it("keeps the mark when both arms have it", () => {
    const mark = JSON.stringify({ outcome: "settled", inputMs: 1000, contentMs: 1098 });
    const arm = Array.from({ length: 6 }, () => ({
      step: step({ interactionMarks: [mark] }),
      busy: false,
    }));
    const content = compareArms(arm, arm)[0]?.metrics.find((m) => m.metric === "firstContentMs");
    assert.equal(content?.a?.median, 98);
  });
});

describe("idleLine", () => {
  it("counts the steps left out, and names what keeps Wave busy only when most were", () => {
    assert.equal(
      idleLine({ notIdle: 0, of: 60 }, { notIdle: 0, of: 60 }),
      "Idle: Wave went idle before every touch.",
    );
    assert.equal(
      idleLine({ notIdle: 6, of: 60 }, { notIdle: 2, of: 60 }),
      "Idle: Wave never went idle before 6 of A's 60 steps and 2 of B's 60, left out.",
    );
    assert.match(
      idleLine({ notIdle: 40, of: 60 }, { notIdle: 2, of: 60 }),
      /left out\. Something kept it busy: turn Normalize Volume off/,
    );
  });
});

describe("notIdleSteps", () => {
  it("counts each arm's steps played on a Wave that never went idle", () => {
    const quiet = (reached: boolean): ArmStep => ({
      step: step({ quiet: { reached, waitedMs: 3000, msPerS: reached ? 80 : 800, idle: null } }),
      busy: false,
    });
    assert.deepEqual(notIdleSteps([quiet(true), quiet(false), quiet(false)]), {
      notIdle: 2,
      of: 3,
    });
  });
});

describe("formatComparisonTable", () => {
  it("reports the change as a percentage of A's median, with the ms beside it", () => {
    const arm = (ui: number): ArmStep[] =>
      Array.from({ length: 6 }, () => ({
        step: step({ threadWork: { uiMs: ui, renderMs: 5, jsMs: 3, processMs: 20 } }),
        busy: false,
      }));
    const table = formatComparisonTable(compareArms(arm(8), arm(14)), { a: "1.70.0", b: "main" });
    assert.match(table, /\| Change \|/);
    assert.match(table, /\| \+75% \(\+6 ms\) \|/);
  });
});
