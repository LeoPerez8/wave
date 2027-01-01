import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  attribute,
  attributionSql,
  CATEGORIES,
  correlateFrames,
  correlateLift,
  parseAttribution,
  parseClockOffset,
  phaseWindows,
  stepWindows,
  withTraceDisplays,
} from "./traceAttribution.ts";

import { readResults } from "./results.ts";

it("rejects repeated tokens in saved steps even without a matching trace", () => {
  const direct = { token: "1", atMs: 4, completedMs: 2, deadlineMs: 3 };
  const pending = { token: "1", window: null, completedMs: 2, deadlineMs: 3 };
  const duplicate = { ...direct, token: "2" };
  const unique = { ...direct, token: "3" };
  const data = readResults(
    JSON.stringify({
      type: "step",
      displayFrames: [direct, duplicate, duplicate, unique],
      pendingFrames: [pending],
    }),
  );
  const [step] = withTraceDisplays(data).steps;
  assert.deepEqual(step?.displayFrames, [unique]);
  assert.deepEqual(step?.pendingFrames, []);
});

const windows = [
  { id: "hold#1", startMs: 2_470_641, endMs: 2_471_541 },
  { id: "hold#2", startMs: 2_572_000, endMs: 2_572_540 },
];

it("pairs only a single native lift with the exact Android down event, rejecting stale or duplicated markers", () => {
  const line = '-1,"WaveLift:100:107",111000000';
  assert.deepEqual(correlateLift(100, line, 1000000), { downMs: 100, liftMs: 107, handlerMs: 110 });
  assert.equal(correlateLift(101, line, 0), undefined);
  assert.equal(correlateLift(100, line + "\n" + line, 0), undefined);
  assert.equal(correlateLift(100, line.replace(":107", ":99"), 0), undefined);
  assert.equal(correlateLift(100, line.replace(":107", ":113"), 0), undefined);
});

describe("SurfaceFlinger presentation clocks (#2246)", () => {
  const frame = {
    token: "123",
    window: "dev.leoperez.wave/dev.leoperez.wave.MainActivity/android.view.ViewRootImpl@abc",
    completedMs: 55,
    deadlineMs: 50,
  };
  const presented = '123,"TX - dev.leoperez.wave/dev.leoperez.wave.MainActivity#45",60000000';
  it("joins only the Activity's exact surface frame token, adjusting BOOTTIME to MONOTONIC", () => {
    const rows = correlateFrames([frame], presented, 1_000_000);
    assert.deepEqual(rows, [{ token: "123", completedMs: 55, deadlineMs: 50, atMs: 59 }]);
  });
  it("requires an identified launcher window even with an exact token and a single layer", () => {
    const alias = "dev.leoperez.wave/dev.leoperez.wave.LauncherIcon_teal_ember";
    const csv = '123,"TX - ' + alias + '#413",60000000';
    const pending = { ...frame, window: alias };
    const popup = { ...frame, window: "dev.leoperez.wave/PopupWindow:1a2b" };
    assert.deepEqual(correlateFrames([pending], csv, 5_000_000), [
      { token: "123", completedMs: 55, deadlineMs: 50, atMs: 55 },
    ]);
    assert.deepEqual(correlateFrames([pending], csv, 5_000_001), []);
    assert.deepEqual(correlateFrames([popup], csv, 0), []);
    assert.deepEqual(correlateFrames([pending, popup], csv, 0), []);
    assert.deepEqual(
      correlateFrames([pending], csv + "\n" + csv.replace(alias, popup.window), 0),
      [],
    );
    assert.deepEqual(correlateFrames([{ ...frame, window: null }], csv, 0), []);
    const stale = "GPU HISTOGRAM: 0ms=0";
    assert.deepEqual(
      correlateFrames([{ ...frame, window: stale }], csv.replace(alias, stale), 0),
      [],
    );
  });

  it("counts every trace token before validating its layer and timestamp", () => {
    const control = { ...frame, token: "124" };
    for (const invalid of [
      '123,"",61000000',
      "123,NULL,61000000",
      '123,"broken,61000000',
      presented.replace("60000000", ""),
      presented.replace("60000000", "NULL"),
      presented.replace("60000000", "61ms"),
      "123",
    ]) {
      for (const pair of [
        [presented, invalid],
        [invalid, presented],
      ]) {
        const csv = [
          '"token","layer","display_ns"',
          ...pair,
          '-1,"WaveLift:123:130",140000000',
          presented.replace("123", "124"),
        ].join("\n");
        assert.deepEqual(
          correlateFrames([frame, control], csv, 0),
          [{ token: "124", completedMs: 55, deadlineMs: 50, atMs: 60 }],
          csv,
        );
      }
    }
  });

  it("rejects ambiguous frames, other windows, missing tokens and displays before completion", () => {
    for (const csv of [
      presented + "\n" + presented,
      presented.replace("MainActivity", "Popup"),
      presented.replace("123", "124"),
      presented.replace("60000000", "54000000"),
    ]) {
      assert.deepEqual(correlateFrames([frame], csv, 0), []);
    }
    assert.deepEqual(correlateFrames([frame, frame], presented, 0), []);
  });
});

describe("attributing an attempt's window from a trace (#2246)", () => {
  it("puts each window on the trace's clock, BOOTTIME, from the runner's MONOTONIC ms", () => {
    const sql = attributionSql("dev.leoperez.wave", windows, -28_300);
    assert.match(sql, /\(0, 2470640971700, 2471540971700\)/);
    assert.match(sql, /\(1, 2571999971700, 2572539971700\)/);
    assert.match(sql, /WHERE name = 'dev\.leoperez\.wave'/);
  });

  it("attributes only identified WindowManager and session binder calls to window IPC", () => {
    const sql = attributionSql("dev.leoperez.wave", windows, 0);
    assert.match(sql, /aidl_name GLOB '\*IWindowSession::\*'/);
    assert.match(sql, /aidl_name GLOB '\*IWindowManager::\*'/);
    assert.match(sql, /THEN 'uiBinderWindowManager'/);
    assert.match(sql, /WHEN server_process = 'system_server' THEN 'uiBinderSystemServer'/);
  });

  it("reads BOOTTIME minus MONOTONIC from the first clock snapshot", () => {
    const csv = [
      '"clock_name","clock_value"',
      '"BOOTTIME",2426170635000',
      '"REALTIME",1797295198317774500',
      '"MONOTONIC",2426170663300',
    ].join("\n");
    assert.equal(parseClockOffset(csv), -28_300);
    assert.throws(() => parseClockOffset('"REALTIME",1'), /no clock snapshot/);
  });

  it("gives every window every category, zero where the trace showed nothing", () => {
    const csv = [
      '"wid","category","ms"',
      '0,"uiBinderSystemServer",873.23',
      '0,"uiRunnable",725.61',
      '1,"renderThread",539.85',
      '1,"notACategory",5',
      '7,"gc",1',
    ].join("\n");
    const result = parseAttribution(csv, windows);
    assert.deepEqual([...result.keys()], ["hold#1", "hold#2"]);
    assert.equal(result.get("hold#1")?.uiBinderSystemServer, 873.23);
    assert.equal(result.get("hold#1")?.renderThread, 0);
    assert.equal(result.get("hold#2")?.renderThread, 539.85);
    assert.deepEqual(Object.keys(result.get("hold#2")!), [...CATEGORIES]);
  });
});

describe("each step's window", () => {
  it("keeps the handler and response proxies separate from verified content presentation", () => {
    const step = {
      scenario: "push-library",
      measure: "push",
      touchAt: 10,
      inputToJsMs: 6,
      responseMs: 24,
      flushComplete: true,
      interactionMarks: [
        JSON.stringify({
          kind: "push",
          id: 1,
          origin: "lift",
          outcome: "settled",
          inputMs: 11,
          contentMs: 45,
          drawMs: 60,
        }),
      ],
      displayFrames: [{ token: "15", atMs: 68, completedMs: 60, deadlineMs: 62 }],
    };
    const observed = phaseWindows([step]);
    assert.deepEqual(observed, [
      { id: "push-library/push#0/input", startMs: 10, endMs: 16 },
      { id: "push-library/push#0/processing", startMs: 16, endMs: 34 },
      { id: "push-library/push#0/presentation", startMs: 45, endMs: 68 },
    ]);
    assert.deepEqual(phaseWindows([{ ...step, displayFrames: [] }]), observed.slice(0, 2));
    assert.deepEqual(phaseWindows([{ ...step, measure: "pop", inputToJsMs: 25 }]), [
      { id: "push-library/pop#0/input", startMs: 10, endMs: 35 },
    ]);
  });

  it("does not label a hold's touch-down as its delayed handler or a typed mark as a key event", () => {
    assert.deepEqual(
      phaseWindows([
        { scenario: "hold-song", measure: "menu", touchAt: 5, inputToJsMs: 4, responseMs: 12 },
        {
          scenario: "search-typing",
          measure: "type",
          touchAt: null,
          fromMarkAt: 50,
          inputToJsMs: null,
          responseMs: 30,
        },
      ]),
      [{ id: "search-typing/type#1/processing", startMs: 50, endMs: 80 }],
    );
  });

  it("leaves a trace with no matched attempts empty without running invalid SQL", () => {
    assert.equal(attribute("unused", "dev.leoperez.wave", []).size, 0);
  });

  it("uses Home startup stamps, the first typed mark and the observed fling window", () => {
    const noTouch = { touchAt: null, responseMs: null };
    const steps = [
      {
        ...noTouch,
        scenario: "startup",
        measure: "cold",
        appStartup: {
          "startup.startTime": 100,
          "startup.contentAt": 900,
        },
      },
      { ...noTouch, scenario: "search-typing", measure: "type", fromMarkAt: 1200, responseMs: 77 },
      { scenario: "scroll-songs", measure: "fling-up", touchAt: 1400, responseMs: null },
    ];
    assert.deepEqual(stepWindows(steps, [], 0, 2500), [
      { id: "startup/cold#0", startMs: 100, endMs: 900 },
      { id: "search-typing/type#1", startMs: 1200, endMs: 1277 },
      { id: "scroll-songs/fling-up#2", startMs: 1400, endMs: 3900 },
    ]);
  });

  it("runs a hold from its delay elapsing to the menu's frame, after the warm-up's line", () => {
    const steps = [
      { scenario: "hold-home-card", measure: "menu", touchAt: 1000, responseMs: null },
      { scenario: "hold-home-card", measure: "menu", touchAt: 9000, responseMs: null },
    ];
    const menus = [
      { delayMs: 500, firstFrameMs: 999 },
      { delayMs: 500, firstFrameMs: 300 },
      { delayMs: 400, firstFrameMs: 40 },
    ];
    assert.deepEqual(stepWindows(steps, menus, 1), [
      { id: "hold-home-card/menu#0", startMs: 1500, endMs: 1800 },
      { id: "hold-home-card/menu#1", startMs: 9400, endMs: 9440 },
    ]);
  });

  it("runs a tap from the touch to its response, and skips a step missing either", () => {
    const steps = [
      { scenario: "push-library", measure: "push", touchAt: 50, responseMs: 120 },
      { scenario: "push-library", measure: "pop", touchAt: null, responseMs: 80 },
      { scenario: "push-library", measure: "push", touchAt: 900, responseMs: null },
    ];
    assert.deepEqual(stepWindows(steps, [], 0), [
      { id: "push-library/push#0", startMs: 50, endMs: 170 },
    ]);
  });
});
