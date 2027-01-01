import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { comparability, readResults, stepPresentations, type RunRecord } from "./results.ts";

import { parseGfxinfo } from "./device.ts";

it("rejects tokens repeated across any windows before choosing direct or traced displays", () => {
  const main = "dev.leoperez.wave/dev.leoperez.wave.MainActivity";
  const popup = "dev.leoperez.wave/PopupWindow:1a2b";
  const block = (window: string, rows: string[]) => `Window: ${window}
---PROFILEDATA---
FrameTimelineVsyncId,IntendedVsync,FrameCompleted,FrameDeadline,DisplayPresentTime,
${rows.join("\n")}
---PROFILEDATA---
`;
  const direct = (id: number) => id + ",1000000,2000000,3000000,4000000,";
  const pending = (id: number) => id + ",1000000,2000000,3000000,0,";
  const { frames } = parseGfxinfo(
    block(main, [direct(1), direct(2), direct(3), pending(4), direct(5), pending(6)]) +
      block(popup, [direct(1), pending(2), pending(4)]) +
      block("unknown", [pending(3)]),
  );
  const displayFrames = [{ token: "5", atMs: 4, completedMs: 2, deadlineMs: 3 }];
  assert.deepEqual(stepPresentations(frames, false), { displayFrames });
  assert.deepEqual(stepPresentations(frames, true), {
    displayFrames,
    pendingFrames: [{ token: "6", window: main, completedMs: 2, deadlineMs: 3 }],
  });
  assert.equal(frames.length, 10);
});

const RUN: RunRecord = {
  type: "run",
  schema: 1,
  run: "baseline",
  label: "baseline",
  startedAt: "2026-10-16T12:00:00.000Z",
  dryRun: false,
  runner: {},
  apk: {
    package: "dev.leoperez.wave",
    versionName: "0.5.3-ti",
    versionCode: 503,
    lastUpdateTime: null,
    commit: "6f32163",
    file: null,
  },
  device: {
    serial: "RQCX208NW4R",
    manufacturer: "samsung",
    model: "SM-S926B",
    android: "16",
    sdk: 36,
    fingerprint: "samsung/x/y:16/A/1:user/release-keys",
  },
  display: {
    refreshRateHz: 120,
    peakRefreshRate: "120.0",
    minRefreshRate: null,
    refreshRateMode: "1",
  },
  animationScales: { window: "1.0", transition: "1.0", animator: "1.0" },
  compilation: { status: "speed-profile", reason: "bg-dexopt" },
  perfBuild: true,
  library: {
    tracks: 10_000,
    playlists: 30,
    playlistItems: 5_000,
    largestPlaylist: 2_000,
    playEvents: 50_000,
  },
  importLink: null,
  app: null,
  thermalStatus: 0,
  manual: {},
};

describe("comparability", () => {
  it("warns before comparing a byte-counting audit to a latency run", () => {
    assert.deepEqual(comparability(RUN, { ...RUN, app: { payloadBytes: true } }), [
      "Payload size audit: false, then true.",
    ]);
  });
  it("has nothing to say about two runs on the same phone, set up the same way", () => {
    assert.deepEqual(comparability(RUN, { ...RUN, apk: { ...RUN.apk, commit: "abc1234" } }), []);
  });

  it("warns when the phone, its refresh rate or the compiler filter differ", () => {
    const after: RunRecord = {
      ...RUN,
      device: { ...RUN.device, model: "Pixel 8" },
      display: { ...RUN.display, refreshRateHz: 60 },
      compilation: { status: "verify", reason: "install" },
    };
    assert.deepEqual(comparability(RUN, after), [
      "Different phones: SM-S926B, then Pixel 8.",
      "Refresh rate: 120 Hz, then 60 Hz.",
      "Compiler filter: speed-profile, then verify.",
    ]);
  });

  it("warns when the Library grew or shrank by more than 1%", () => {
    const after: RunRecord = {
      ...RUN,
      library: { ...RUN.library, tracks: 10_050, playEvents: 60_000 },
    };
    assert.deepEqual(comparability(RUN, after), ["Play history: 50000, then 60000."]);
  });

  it("warns when one run is a perf build and the other isn't, or either is a dry run", () => {
    assert.deepEqual(comparability(RUN, { ...RUN, perfBuild: false, dryRun: true }), [
      "Perf build: yes, then no.",
      "A dry run's numbers are simulated: don't compare them.",
    ]);
  });

  it("says which run's build had the React Compiler on", () => {
    const on: RunRecord = { ...RUN, app: { reactCompiler: true } };
    assert.deepEqual(comparability({ ...RUN, app: { reactCompiler: false } }, on), [
      "React Compiler: off, then on.",
    ]);
    assert.deepEqual(comparability(RUN, on), ["React Compiler: unknown, then on."]);
    assert.deepEqual(comparability(on, on), []);
    // Builds from before #728 don't say, and had it off.
    assert.deepEqual(comparability(RUN, { ...RUN, app: { reactCompiler: false } }), []);
  });

  it("warns when playlist-opening runs used different playlists", () => {
    const before = { ...RUN, runner: { playlist: "Alternative pop" } };
    const after = { ...RUN, runner: { playlist: "Long import" } };
    assert.deepEqual(comparability(before, after), [
      "Playlist fixture: Alternative pop, then Long import.",
    ]);
  });

  it("warns when one run played music and the other didn't (#1559)", () => {
    const before = { ...RUN, runner: { playing: true } };
    const after = { ...RUN, runner: {} };
    assert.deepEqual(comparability(before, after), ["Music playing: yes, then no."]);
  });
});

/** A perf build's run that drew its glass with [probe] and a blur of [blur]. */
const glass = (probe: string, blur = 24): RunRecord => ({
  ...RUN,
  app: {
    "glass.probe": probe,
    "glass.blur": blur,
    "glass.refraction": 12,
    "glass.tint": 72,
    "glass.rim": true,
  },
});

describe("comparability of the glass", () => {
  it("says which glass probe each side drew, so a probe comparison reads as one", () => {
    assert.deepEqual(comparability(glass("live"), glass("off")), ["Glass probe: live, then off."]);
  });

  it("warns when the owner's glass settings differ between the runs", () => {
    assert.deepEqual(comparability(glass("live"), glass("live", 40)), [
      "Glass settings: blur 24, refraction 12, tint 72, rim true, then blur 40, refraction 12, tint 72, rim true.",
    ]);
  });

  it("has nothing to say about builds that report no glass", () => {
    assert.deepEqual(comparability(RUN, RUN), []);
  });
});

describe("readResults", () => {
  it("sorts a file's records by type", () => {
    const text = [
      JSON.stringify(RUN),
      JSON.stringify({
        type: "error",
        run: "baseline",
        scenario: "import",
        variant: "import",
        message: "no link",
      }),
      "",
      JSON.stringify({ type: "end", run: "baseline", finishedAt: "x", thermalStatus: 1 }),
    ].join("\n");
    const results = readResults(text);
    assert.equal(results.run?.label, "baseline");
    assert.equal(results.errors[0]?.message, "no link");
    assert.equal(results.end?.thermalStatus, 1);
    assert.deepEqual(results.steps, []);
  });
});
