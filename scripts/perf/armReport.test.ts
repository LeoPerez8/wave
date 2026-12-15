import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  armRows,
  armScans,
  contractVerdict,
  formatArmPhases,
  formatArmRows,
  headline,
  menuLines,
  nearestRank,
  ranks,
  scanLines,
  type LoadedRun,
  type Manifest,
} from "./armReport.ts";
import type { MeasuredStep, Results } from "./results.ts";

const step = (
  scenario: string,
  measure: string,
  responseMs: number | null,
  frames: { total: number; deadlineMissed: number },
): MeasuredStep =>
  ({
    type: "step",
    run: "r",
    scenario,
    variant: "idle",
    measure,
    iteration: 1,
    index: 0,
    responseMs,
    firstFrameMs: responseMs === null ? null : responseMs - 10,
    frames,
  }) as unknown as MeasuredStep;

const results = (steps: MeasuredStep[], pssKb: number[] = []): Results => ({
  run: null,
  steps,
  memory: pssKb.map((totalPssKb) => ({
    type: "memory",
    run: "r",
    scenario: steps[0]?.scenario ?? "",
    variant: "idle",
    totalPssKb,
  })),
  errors: [],
  traces: [],
  end: null,
});

const run = (
  arm: string,
  round: number,
  data: Results,
  logText = "",
  extra: Partial<LoadedRun> = {},
): LoadedRun => ({
  arm,
  round,
  fixture: "reference",
  condition: "quiet",
  scenario: data.steps[0]?.scenario ?? "",
  results: "x.jsonl",
  since: "2026-12-14T00:00:00.000Z",
  data,
  logText,
  ...extra,
});

const manifest: Manifest = { device: "weak", arms: ["1.70.0-ti", "main"], runs: [] };

describe("nearest ranks over intended attempts (#2246)", () => {
  it("ranks a missing attempt above every measured one, never dropping it", () => {
    assert.equal(nearestRank([10, 20, 30], 4, 50), 20);
    assert.equal(nearestRank([10, 20, 30], 4, 90), null);
    assert.equal(nearestRank([10, 20, 30, 40], 4, 90), 40);
    assert.equal(nearestRank([], 0, 50), null);
  });

  it("reports coverage as measured over intended", () => {
    const r = ranks([5, 1, 3], 4);
    assert.deepEqual([r.measured, r.coverage, r.p50Ms, r.worstMs], [3, 0.75, 3, null]);
  });
});

describe("long-press menus in the app log", () => {
  const log = [
    "2026-12-13T23:59:59.000Z I WaveTiming: Long-press menu on /: delay 500 ms, then first frame 40 ms after it (budget 50 ms); meanwhile: none",
    "2026-12-14T00:00:01.000Z I WaveTiming: Slow long-press menu on /library: delay 500 ms, then first frame 1.2 s after it on screen (JS 90 ms) (budget 50 ms); meanwhile: none",
    "2026-12-14T00:00:02.000Z I WaveTiming: Slow tab to /library from /: response 80 ms",
    "2026-12-14T00:00:03.000Z I WaveTiming: Long-press menu on /playlists: delay 400 ms, then first frame 45 ms after it (budget 50 ms); meanwhile: none",
  ].join("\n");

  it("reads each menu's first frame after its delay, from the window's start", () => {
    assert.deepEqual(
      menuLines(log, "2026-12-14T00:00:00.000Z").map((m) => [m.from, m.delayMs, m.firstFrameMs]),
      [
        ["/library", 500, 1200],
        ["/playlists", 400, 45],
      ],
    );
  });

  it("stops at the window's end", () => {
    assert.equal(menuLines(log, "", "2026-12-14T00:00:02.000Z").length, 2);
  });
});

describe("arms pooled over rounds", () => {
  it("splits the same verified tap into dispatch, content and presented intervals without filling a missing phase", () => {
    const measured = {
      ...step("push-release-playlist", "push", 120, { total: 1, deadlineMissed: 0 }),
      touchAt: 10,
      singleTap: true,
      flushComplete: true,
      phasesMs: { "playlist.releaseAll": 180 },
      nativeLift: { downMs: 10, liftMs: 15, handlerMs: 18 },
      interactionMarks: [
        JSON.stringify({
          id: 2,
          kind: "push",
          origin: "lift",
          outcome: "settled",
          inputMs: 15,
          contentMs: 40,
          drawMs: 45,
        }),
      ],
      displayFrames: [{ token: "a", completedMs: 45, atMs: 50, deadlineMs: 49 }],
    };
    const [row] = armRows(manifest, [
      run("main", 1, results([measured, { ...measured, displayFrames: [], phasesMs: {} }])),
    ]);
    assert.equal(row?.verifiedTap?.inputDelay.p50Ms, 3);
    assert.equal(row?.verifiedTap?.processing.p50Ms, 22);
    assert.equal(row?.verifiedTap?.presentation.p50Ms, 10);
    assert.equal(row?.verifiedTap?.processing.coverage, 0.5);
    assert.equal(row?.releaseCommit?.p50Ms, 180);
    assert.equal(row?.releaseCommit?.coverage, 0.5);
  });
  it("shows Android presentation coverage separately from response mark coverage", () => {
    const [row] = armRows(manifest, [
      run("main", 1, results([step("queue", "open", 20, { total: 1, deadlineMissed: 0 })])),
    ]);
    const table = formatArmPhases([{ ...row!, presented: ranks([45], 2) }]);
    assert.match(table, /Verified coverage/);
    assert.match(table, /1\/2 \(50\.0%\)/);
  });

  it("excludes gesture delays and backwards processing times and keeps typed mark intervals", () => {
    const sample = (scenario: string, inputToJsMs: number | null, fromMarkAt?: number) =>
      armRows(manifest, [
        run(
          "main",
          1,
          results([
            {
              ...step(scenario, "type", 20, { total: 0, deadlineMissed: 0 }),
              inputToJsMs,
              fromMarkAt,
            },
          ]),
        ),
      ])[0]!.phases;
    assert.equal(sample("hold-song", 1).inputDelay.measured, 0);
    assert.equal(sample("hold-song", 1).processing.measured, 0);
    assert.equal(sample("push-library", 23).processing.measured, 0);
    assert.equal(sample("push-library", -1).inputDelay.measured, 0);
    assert.equal(sample("search-typing", null, 44).processing.p50Ms, 20);
  });

  it("keeps interrupted iterations and entirely skipped steps in the coverage denominator", () => {
    const interrupted = results([
      step("push-library", "push", 34, { total: 4, deadlineMissed: 1 }),
    ]);
    const rows = armRows(manifest, [
      run("main", 1, {
        ...interrupted,
        run: {
          runner: {
            iterations: 4,
            scenarios: ["push-library"],
            variants: ["idle"],
            tabs: ["Home", "Library", "Playlists"],
          },
        } as unknown as Results["run"],
      }),
    ]);
    assert.deepEqual(
      rows.map((r) => [r.action, r.response.intended, r.response.measured, r.response.p50Ms]),
      [
        ["push-library/pop", 4, 0, null],
        ["push-library/push", 4, 1, null],
      ],
    );
  });

  it("counts all ten planned tab taps for each interrupted iteration", () => {
    const interrupted = results([step("tab-switch", "tab", 10, { total: 4, deadlineMissed: 0 })]);
    const [row] = armRows(manifest, [
      run("main", 1, {
        ...interrupted,
        run: {
          runner: {
            iterations: 2,
            scenarios: ["tab-switch"],
            variants: ["idle"],
            tabs: ["Home", "Library", "Playlists"],
          },
        } as unknown as Results["run"],
      }),
    ]);
    assert.equal(row!.response.intended, 20);
    assert.equal(row!.phases.inputDelay.intended, 20);
  });

  it("pools every round's attempts into one rank and sums frames, never averaging percentiles", () => {
    const rows = armRows(manifest, [
      run(
        "main",
        1,
        results(
          [
            step("tab-switch", "tab", 30, { total: 10, deadlineMissed: 1 }),
            step("tab-switch", "tab", 90, { total: 10, deadlineMissed: 0 }),
          ],
          [300_000, 400_000],
        ),
      ),
      run(
        "main",
        2,
        results([
          step("tab-switch", "tab", 20, { total: 10, deadlineMissed: 0 }),
          step("tab-switch", "tab", null, { total: 10, deadlineMissed: 3 }),
        ]),
      ),
    ]);
    assert.equal(rows.length, 1);
    const row = rows[0]!;
    assert.equal(row.rounds, 2);
    assert.deepEqual(
      [row.response.intended, row.response.measured, row.response.p50Ms, row.response.p90Ms],
      [4, 3, 30, null],
    );
    assert.equal(row.missRate, 4 / 40);
    assert.equal(row.peakPssMb, Math.round(400_000 / 1024));
    assert.equal(headline(row)?.source, "response");
  });

  it("judges a hold on the log's menu frame, skipping the warm-up's hold", () => {
    const log = [
      "2026-12-14T00:00:01.000Z I WaveTiming: Long-press menu on /: delay 500 ms, then first frame 999 ms after it (budget 50 ms)",
      "2026-12-14T00:00:02.000Z I WaveTiming: Long-press menu on /: delay 500 ms, then first frame 30 ms after it (budget 50 ms)",
      "2026-12-14T00:00:03.000Z I WaveTiming: Long-press menu on /: delay 500 ms, then first frame 40 ms after it (budget 50 ms)",
    ].join("\n");
    const [row] = armRows(manifest, [
      run(
        "1.70.0-ti",
        1,
        results([
          step("hold-home-card", "menu", null, { total: 5, deadlineMissed: 0 }),
          step("hold-home-card", "menu", null, { total: 5, deadlineMissed: 0 }),
        ]),
        log,
        { warmupHolds: 1 },
      ),
    ]);
    assert.deepEqual(
      [headline(row!)?.source, row!.menu?.p50Ms, row!.menu?.worstMs],
      ["menu", 30, 40],
    );
    assert.deepEqual(contractVerdict(row!, 60), {
      p90: false,
      p99: true,
      missRate: true,
      pss: null,
    });
  });

  it("counts JS blocks over 50 ms in the scenario's log window only", () => {
    const log = [
      "2026-12-13T23:00:00.000Z W WaveBlocks: JS blocked 400 ms on / by build Home's mixes",
      "2026-12-14T00:00:05.000Z W WaveBlocks: JS blocked 72 ms on /library by no background work",
      "2026-12-14T00:00:06.000Z W WaveBlocks: JS blocked 40 ms on /library by no background work",
    ].join("\n");
    const [row] = armRows(manifest, [
      run(
        "main",
        1,
        results([step("push-library", "push", 60, { total: 4, deadlineMissed: 0 })]),
        log,
      ),
    ]);
    assert.deepEqual([row!.jsBlocks, row!.longestJsBlockMs], [1, 72]);
  });

  it("lists the arms in the manifest's order and marks the contract per row", () => {
    const rows = armRows(manifest, [
      run("main", 1, results([step("queue", "open", 20, { total: 100, deadlineMissed: 0 })])),
      run("1.70.0-ti", 1, results([step("queue", "open", 80, { total: 100, deadlineMissed: 5 })])),
    ]);
    assert.deepEqual(
      rows.map((row) => row.arm),
      ["1.70.0-ti", "main"],
    );
    const table = formatArmRows(rows, 60);
    assert.match(
      table,
      /\| queue\/open \| main \| response \| 1 \| 100% \| 20 \| 20–20 \| 20 \| 20 \| 20 \| 0\.0% of 100 .*\| pass \| pass \| pass \|/,
    );
    assert.match(table, /\| queue\/open \| 1\.70\.0-ti .*\| FAIL \| FAIL \| FAIL \|/);
  });
});

describe("a cold launch", () => {
  it("is judged from the process start to Home's first content, beside am start", () => {
    const launch = (total: number, content: number): MeasuredStep =>
      ({
        ...step("startup", "cold", null, { total: 3, deadlineMissed: 3 }),
        launch: { status: "ok", totalTimeMs: total },
        appStartup: { "startup.startTime": 1000, "startup.contentAt": 1000 + content },
      }) as unknown as MeasuredStep;
    const [row] = armRows(manifest, [
      run("main", 1, results([launch(4800, 6000), launch(5200, 6400), launch(4000, 5000)])),
    ]);
    assert.deepEqual(
      [headline(row!)?.source, row!.homeContent?.p50Ms, row!.launch?.p50Ms],
      ["homeContent", 6000, 4800],
    );
  });
});

describe("menu lines' JS frame and background work", () => {
  it("reads the JS first frame and what ran meanwhile, and leaves them out when a line lacks them", () => {
    const text = [
      "2026-12-15T01:34:04.724Z I WaveTiming: Slow long-press menu on /: delay 500 ms, then first frame 330 ms after it on screen (JS 399 ms) (budget 100 ms); meanwhile: scan; offline; longest JS block 180 ms",
      "2026-12-15T01:34:11.807Z I WaveTiming: Long-press menu on /library: delay 500 ms, then first frame 1.2 s after it (budget 100 ms)",
    ].join("\n");
    const [first, second] = menuLines(text);
    assert.equal(first?.jsFirstFrameMs, 399);
    assert.equal(first?.meanwhile, "scan");
    assert.equal(second?.firstFrameMs, 1200);
    assert.equal(second?.jsFirstFrameMs, undefined);
    assert.equal(second?.meanwhile, undefined);
  });
});

describe("scans per arm", () => {
  const line = (at: string, read: number, seconds: string) =>
    `${at} I WaveScan: Scan done (incremental): 3000 found, ${read} read, ${read} saved in 1 batches, ${seconds} s; saves 0.4 s (longest 90 ms, slice now 2), Library changes 0.1 s (longest 10 ms), waiting 1.0 s`;

  it("parses a scan's files and times", () => {
    const [scan] = scanLines(line("2026-12-15T01:00:00.000Z", 120, "12.5"));
    assert.deepEqual(scan, {
      at: "2026-12-15T01:00:00.000Z",
      kind: "incremental",
      found: 3000,
      read: 120,
      saved: 120,
      ms: 12500,
      savingMs: 400,
      announcingMs: 100,
    });
  });

  it("keeps scans that read files apart from no-op ones, each with its rounds' p50", () => {
    const manifest: Manifest = { device: "d", arms: ["a", "b"], runs: [] };
    const empty = results([]);
    const rows = armScans(manifest, [
      run("b", 1, empty, line("2026-12-15T01:00:00.000Z", 0, "3.0"), {
        since: "2026-12-15T00:00:00.000Z",
      }),
      run("a", 1, empty, line("2026-12-15T01:00:00.000Z", 50, "8.0"), {
        since: "2026-12-15T00:00:00.000Z",
      }),
      run(
        "a",
        2,
        empty,
        [
          line("2026-12-15T01:00:00.000Z", 50, "6.0"),
          line("2026-12-15T02:00:00.000Z", 0, "2.0"),
        ].join("\n"),
        { since: "2026-12-15T00:00:00.000Z" },
      ),
      // A scan before the run's window belongs to the run before it.
      run("a", 2, empty, line("2026-12-14T23:00:00.000Z", 50, "99.0"), {
        since: "2026-12-15T00:00:00.000Z",
      }),
    ]);
    assert.deepEqual(
      rows.map((row) => [
        row.scan,
        row.arm,
        row.duration.measured,
        row.duration.p50Ms,
        row.roundP50s,
      ]),
      [
        ["incremental, nothing read", "a", 1, 2000, [2000]],
        ["incremental, nothing read", "b", 1, 3000, [3000]],
        ["incremental, read files", "a", 2, 6000, [8000, 6000]],
      ],
    );
  });
});
