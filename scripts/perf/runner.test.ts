import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { FakeDevice } from "./fakeDevice.ts";
import { summarize, type StepRecord } from "./metrics.ts";
import { readResults } from "./results.ts";
import { edgeDragCommand, runPerf, type RunOptions } from "./runner.ts";
import { ALL_SCENARIOS, GLASS_SCENARIOS } from "./scenarios.ts";

const dir = mkdtempSync(join(tmpdir(), "wave-perf-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const options = (name: string, overrides: Partial<RunOptions> = {}): RunOptions => ({
  package: "dev.leoperez.wave",
  label: "test",
  scenarios: ALL_SCENARIOS,
  variants: ["idle"],
  iterations: 2,
  config: { tabs: ["Home", "Library", "Playlists"], artist: "Radiohead", playlist: "Favorites" },
  importLink: "https://music.youtube.com/playlist?list=PLdryrun",
  settleMs: 1_200,
  windowMs: 2_500,
  launchSettleMs: 6_000,
  memoryIdleMs: 3_000,
  flushTimeoutMs: 3_000,
  commit: null,
  runnerCommit: "abc1234",
  apkFile: null,
  manual: {},
  compile: null,
  glass: null,
  perfetto: null,
  out: join(dir, `${name}.jsonl`),
  dryRun: true,
  log: () => {},
  now: () => new Date("2026-10-16T12:00:00Z"),
  ...overrides,
});

/** Commands that change the phone's state or Wave's data: never sent by a read-only run (#1550). */
const WRITES =
  /am force-stop|am start.*\s-S|^pm |cmd package compile|settings put|install|KEYCODE_SLEEP|logcat -c|run-as|svc /;

it("rejects a drag that fails to open its panel after a successful warm-up (#2254)", async () => {
  for (const scenario of ["related-drag", "queue-swipe"]) {
    let swipes = 0;
    class DroppedSwipe extends FakeDevice {
      override async shell(command: string, input?: string) {
        if (command.startsWith("input swipe") && ++swipes === 2) return "";
        return super.shell(command, input);
      }
    }
    const opts = options(scenario, { scenarios: [scenario] });
    await runPerf(new DroppedSwipe(), opts);
    const { errors, steps } = readResults(readFileSync(opts.out, "utf8"));
    assert.match(errors[0]?.message ?? "", /Show player/);
    assert.equal(swipes, 2);
    assert.deepEqual(steps, []);
  }
});

it("keeps workload observations for typing and scrolling without timing-session stamps", async () => {
  const { out } = await runPerf(
    new FakeDevice(),
    options("loaded", {
      scenarios: ["search-typing", "scroll-songs"],
      iterations: 1,
    }),
  );
  const { steps, errors } = readResults(readFileSync(out, "utf8"));
  assert.deepEqual(errors, []);
  assert.deepEqual(
    steps.map((step) => step.inputLoads?.length),
    [4, 1, 1],
  );
});

it("opens just after a skip with no idle catch-up wait and records the measured gap", async () => {
  const device = new FakeDevice();
  const { out } = await runPerf(
    device,
    options("immediate", { scenarios: ["now-playing-immediate"], iterations: 1 }),
  );
  const { steps, errors } = readResults(readFileSync(out, "utf8"));
  assert.deepEqual(errors, []);
  assert.ok(device.commands.some((c) => /^input tap \d+ \d+; input tap /.test(c)));
  const gap = steps[0]?.skipToOpen;
  assert.ok(gap && gap.tapsMs > 0 && gap.tapsMs < 400);
  assert.ok(gap.syncedMs >= 0 && gap.syncedMs < gap.tapsMs);
  assert.equal(steps[0]?.measure, "open");
  assert.equal(steps[1]?.skipToOpen, undefined);
});

it("does not count a late post-skip tap as an immediate opening", async () => {
  class Late extends FakeDevice {
    override async shell(command: string, input?: string) {
      if (command.startsWith("input tap ") && command.includes("; input tap ")) {
        const [next, open] = command.split("; ");
        await super.shell(next!);
        await this.sleep(500);
        return super.shell(open!);
      }
      return super.shell(command, input);
    }
  }
  const { out } = await runPerf(
    new Late(),
    options("too-late", { scenarios: ["now-playing-immediate"], iterations: 1 }),
  );
  const { steps, errors } = readResults(readFileSync(out, "utf8"));
  assert.deepEqual(steps, []);
  assert.match(errors[0]?.message ?? "", /400 ms/);
});

it("retains viewport publication and native application with the step that saw them (#2254)", async () => {
  const { out } = await runPerf(
    new FakeDevice({ playlist: "A Date Archive" }),
    options("dated", { scenarios: ["push-release-playlist"], iterations: 1 }),
  );
  const { steps, errors } = readResults(readFileSync(out, "utf8"));
  assert.deepEqual(errors, []);
  const marks = steps[0]?.viewportMarks;
  assert.deepEqual(
    marks?.map((m) => m.name),
    ["playlists.publish", "playlists.apply"],
  );
  assert.equal(JSON.parse(marks![0]!.detail).rows, 1000);
  assert.equal(marks![1]!.at - marks![0]!.at, 6);
  assert.equal(steps[1]?.viewportMarks, undefined);
  assert.ok((steps[0]?.phasesMs?.["playlist.releaseAll"] ?? 0) > 0);
  assert.equal(steps[1]?.phasesMs, undefined);
});

describe("runPerf read-only, on a phone that holds a real user's data (#1550)", () => {
  it("drives a release build without killing Wave, clearing a log or changing a setting", async () => {
    const device = new FakeDevice({ perfBuild: false });
    const { out } = await runPerf(
      device,
      options("read-only", { scenarios: ["push-settings"], readOnly: true }),
    );
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.ok(steps.some((step) => step.measure === "push"));
    assert.deepEqual(
      device.commands.filter((command) => WRITES.test(command)),
      [],
    );
  });

  it("throws away a step another app got into, brings Wave back and plays the step again", async () => {
    const lines: string[] = [];
    const device = new FakeDevice({ perfBuild: false, otherAppAfterTaps: 2 });
    const { out } = await runPerf(
      device,
      options("read-only-away", {
        scenarios: ["push-settings"],
        readOnly: true,
        log: (line) => lines.push(line),
      }),
    );
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    // Two measured iterations of a push and a pop, as without the interruption.
    assert.deepEqual(
      steps.map((step) => `${step.iteration}.${step.measure}`),
      ["1.push", "1.pop", "2.push", "2.pop"],
    );
    assert.ok(device.commands.includes("monkey -p dev.leoperez.wave 1"));
    assert.ok(lines.some((line) => /another app.*again/.test(line)));
  });

  it("holds a song's row still until its menu opens, and records the hold", async () => {
    const device = new FakeDevice({ perfBuild: false });
    const { out } = await runPerf(
      device,
      options("read-only-hold", {
        scenarios: ["hold-song"],
        readOnly: true,
        config: {
          tabs: ["Home", "Library", "Playlists"],
          artist: null,
          playlist: null,
          song: "Airbag",
        },
      }),
    );
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.deepEqual(
      steps.map((step) => step.measure),
      ["menu", "menu"],
    );
    assert.ok(device.commands.includes("input swipe 740 760 740 760 800"));
  });

  it("starts each scenario from Home, where the one before left Wave, without a relaunch", async () => {
    const { out } = await runPerf(
      new FakeDevice({ perfBuild: false }),
      options("read-only-sequence", {
        scenarios: ["push-library", "tab-switch", "push-settings"],
        readOnly: true,
      }),
    );
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.deepEqual(
      [...new Set(steps.map((step) => step.scenario))],
      ["push-library", "tab-switch", "push-settings"],
    );
  });

  it("refuses, before touching the phone, a scenario that changes what Wave holds", async () => {
    const device = new FakeDevice({ perfBuild: false });
    await assert.rejects(
      runPerf(device, options("read-only-skip", { scenarios: ["skip"], readOnly: true })),
      /read-only.*skip/,
    );
    assert.deepEqual(device.commands, []);
  });

  it("refuses an ART compile, a glass probe or playing music, before touching the phone", async () => {
    for (const overrides of [{ compile: "speed" }, { glass: "off" as const }, { playing: true }]) {
      const device = new FakeDevice({ perfBuild: false });
      await assert.rejects(
        runPerf(
          device,
          options("read-only-compile", {
            scenarios: ["push-settings"],
            readOnly: true,
            ...overrides,
          }),
        ),
        /read-only/,
      );
      assert.deepEqual(device.commands, []);
    }
  });
});

describe("runPerf on the simulated phone", () => {
  it("records the run's metadata first", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("meta", { scenarios: ["push-settings"] }),
    );
    const { run } = readResults(readFileSync(out, "utf8"));
    assert.equal(run?.apk.versionName, "0.5.3-ti");
    assert.equal(run?.apk.commit, "0000000");
    assert.equal(run?.device.model, "SM-DRYRUN");
    assert.equal(run?.device.android, "16");
    assert.equal(run?.display.refreshRateHz, 120);
    assert.deepEqual(run?.compilation, { status: "speed-profile", reason: "install-dm" });
    assert.equal(run?.perfBuild, true);
    assert.deepEqual(run?.library, {
      tracks: 12_345,
      playlists: 40,
      playlistItems: 6_000,
      largestPlaylist: 2_500,
      playEvents: 54_321,
    });
  });

  it("measures every step of every scenario from its touch", async () => {
    const { out } = await runPerf(new FakeDevice(), options("all"));
    const { steps, errors, memory } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    const keys = summarize(steps).map((row) => row.key);
    assert.deepEqual(keys, [
      "startup/idle/cold",
      "warm-start/idle/warm",
      "tab-first/idle/first",
      "tab-switch/idle/tab",
      "rapid-tabs/idle/burst",
      "push-settings/idle/push",
      "push-settings/idle/pop",
      "push-library/idle/push",
      "push-library/idle/pop",
      "push-tracklist/idle/push",
      "push-tracklist/idle/pop",
      "push-artist/idle/push",
      "push-artist/idle/pop",
      "push-playlist/idle/push",
      "push-playlist/idle/pop",
      "push-empty/idle/push",
      "push-empty/idle/pop",
      "now-playing/idle/open",
      "now-playing/idle/close",
      "now-playing-skipped/idle/open",
      "now-playing-skipped/idle/close",
      "now-playing-first/idle/open",
      "queue/idle/open",
      "queue/idle/close",
      "queue-first/idle/open",
      "skip/idle/next",
      "skip-library/idle/next",
      "scrub/idle/forward",
      "scrub/idle/back",
      "queue-drag/idle/down",
      "queue-drag/idle/up",
      "scroll-playlist/idle/fling-up",
      "scroll-playlist/idle/fling-down",
      "search-first-tap/idle/first-tap",
      "search-typing/idle/type",
    ]);
    const expecting = steps.filter((step) => step.expectMissing !== null);
    assert.ok(expecting.length > 0);
    for (const step of expecting) {
      assert.equal(step.expectMissing, false, `${step.scenario} ${step.measure} lost its mark`);
      assert.ok((step.responseMs ?? -1) > 0, `${step.scenario} ${step.measure} has no response`);
    }
    // Launches have no touch to count a first frame from. A fling renders more frames than
    // gfxinfo keeps, so its first frame stays empty.
    const launches = new Set(["startup", "warm-start"]);
    for (const step of steps.filter(
      (measured) => !launches.has(measured.scenario) && !measured.measure.startsWith("fling"),
    )) {
      assert.ok(step.firstFrameMs !== null, `${step.scenario} ${step.measure} has no first frame`);
      assert.ok(step.frames.total > 0);
    }
    assert.equal(memory.length, ALL_SCENARIOS.length);
    for (const step of steps.filter((measured) => measured.scenario.startsWith("now-playing"))) {
      const phases = step.phasesMs ?? {};
      for (const [mark, ms] of Object.entries(phases)) {
        assert.ok((ms ?? -1) > 0, `${step.scenario} ${step.measure} has no ${mark}`);
      }
      assert.equal(Object.keys(phases).length, 4);
    }
  });

  it("times a tab's commit and layout apart from its frames, on first and warm visits", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("tabs", { scenarios: ["tab-first", "tab-switch", "rapid-tabs"] }),
    );
    const { steps } = readResults(readFileSync(out, "utf8"));
    for (const step of steps.filter((tab) => tab.scenario !== "rapid-tabs")) {
      assert.ok((step.phasesMs?.["tab.commit"] ?? -1) > 0, `${step.scenario} has no commit`);
      assert.ok((step.phasesMs?.["tab.layout"] ?? -1) > 0, `${step.scenario} has no layout`);
    }
    // A burst counts from its last tap to the tabs settling on the tab it tapped.
    const bursts = steps.filter((step) => step.scenario === "rapid-tabs");
    assert.ok(bursts.length > 0);
    for (const step of bursts) assert.equal(step.expectMissing, false);
  });

  it("compiles with only the APK's shipped profile first when asked for the baseline state", async () => {
    const { out } = await runPerf(
      new FakeDevice({ savedProfile: ["Lcom/example/Learned;"] }),
      options("baseline", { scenarios: ["startup"], compile: "baseline" }),
    );
    const { run } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(run?.compilation, { status: "speed-profile", reason: "cmdline" });
    // The simulated APK ships two rules (one class, one method); what the phone learned is gone.
    assert.deepEqual(run?.artProfile, { install: "INSTALL_SUCCESS", classes: 1, methods: 1 });
  });

  it("drags in dp from its target, at the phone's density", async () => {
    const device = new FakeDevice();
    await runPerf(device, options("drag", { scenarios: ["scrub", "queue-drag"], iterations: 1 }));
    const swipes = device.commands.filter((command) => command.startsWith("input swipe"));
    // The simulated phone draws 3 px a dp. Its scrubber is centred at (720, 2248), and
    // the first Up Next row's Remove button at (1200, 900), with the handle 48 dp right of it.
    // A warm-up iteration, then the measured one, for each scenario.
    assert.equal(swipes.length, 8);
    assert.deepEqual(swipes.slice(0, 2), [
      "input swipe 360 2248 1080 2248 1000",
      "input swipe 1080 2248 360 2248 1000",
    ]);
    assert.deepEqual(swipes.slice(-2), [
      "input swipe 1344 900 1344 1404 800",
      "input swipe 1344 1404 1344 900 800",
    ]);
  });

  it("times cold launches", async () => {
    const { out } = await runPerf(new FakeDevice(), options("startup", { scenarios: ["startup"] }));
    const [launch] = readResults(readFileSync(out, "utf8")).steps as (StepRecord & {
      launch?: { totalTimeMs: number };
    })[];
    assert.equal(launch?.launch?.totalTimeMs, 742);
  });

  it("opens Now Playing once per warm return and closes it before leaving again", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("player-return", { scenarios: ["now-playing-return"] }),
    );
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.deepEqual(
      steps.map((s) => s.launch?.launchState ?? s.measure),
      ["HOT", "open", "close", "HOT", "open", "close"],
    );
    assert.ok(steps.filter((s) => s.measure === "open").every((s) => (s.responseMs ?? 0) > 0));
  });

  it("times warm launches back from the home screen, the process still alive", async () => {
    const { out } = await runPerf(new FakeDevice(), options("warm", { scenarios: ["warm-start"] }));
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    const launches = (steps as (StepRecord & { launch?: { launchState: string } })[]).map(
      (step) => step.launch?.launchState,
    );
    assert.deepEqual(launches, ["HOT", "HOT"]);
  });

  it("returns past the rescan interval, then taps a tab at once (#315); only when asked by name", async () => {
    class Watched extends FakeDevice {
      readonly slept: number[] = [];
      override async sleep(ms: number): Promise<void> {
        this.slept.push(ms);
        return super.sleep(ms);
      }
    }
    const device = new Watched();
    const { out } = await runPerf(device, options("rescan", { scenarios: ["rescan-return"] }));
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.deepEqual(
      summarize(steps).map((row) => row.key),
      ["rescan-return/idle/return", "rescan-return/idle/tab"],
    );
    const returns = (steps as (StepRecord & { launch?: { launchState: string } })[]).filter(
      (step) => step.measure === "return",
    );
    assert.deepEqual(
      returns.map((step) => step.launch?.launchState),
      ["HOT", "HOT"],
    );
    // Away longer than Wave's 60 s rescan interval before each return.
    assert.equal(device.slept.filter((ms) => ms > 60_000).length, 3);
    assert.equal(ALL_SCENARIOS.includes("rescan-return"), false);
  });

  it("cycles the player and Queue at length, sampling retained memory as it goes (#318)", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("soak-player", { scenarios: ["soak-player"], iterations: 10 }),
    );
    const { steps, memory, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.deepEqual(
      summarize(steps).map((row) => row.key),
      [
        "soak-player/idle/open",
        "soak-player/idle/queue-open",
        "soak-player/idle/queue-close",
        "soak-player/idle/close",
      ],
    );
    for (const step of steps.filter((one) => one.expectMissing !== null))
      assert.equal(step.expectMissing, false, `${step.measure} lost its mark`);
    // Before the first measured cycle, then spread over the cycles, the last one included.
    assert.deepEqual(
      memory.map((sample) => sample.iteration),
      [0, 2, 4, 6, 8, 10],
    );
    for (const sample of memory) {
      assert.equal(sample.scenario, "soak-player");
      assert.ok((sample.javaHeapKb ?? 0) > 0);
      assert.ok((sample.views ?? 0) > 0);
    }
    // The JavaScript heap and the playback stores' listeners, at each step's flush.
    assert.ok(steps.every((step) => typeof step.jsHeapUsed === "number"));
    assert.ok(steps.every((step) => typeof step.listeners?.["playback"] === "number"));
    assert.equal(ALL_SCENARIOS.includes("soak-player"), false);
  });

  it("cycles tabs and pushed routes at length, sampling retained memory as it goes (#318)", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("soak-routes", { scenarios: ["soak-routes"], iterations: 5 }),
    );
    const { steps, memory, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.deepEqual(
      summarize(steps).map((row) => row.key),
      [
        "soak-routes/idle/tab",
        "soak-routes/idle/push-albums",
        "soak-routes/idle/pop-albums",
        "soak-routes/idle/push-songs",
        "soak-routes/idle/pop-songs",
        "soak-routes/idle/push-settings",
        "soak-routes/idle/pop-settings",
      ],
    );
    for (const step of steps.filter((one) => one.expectMissing !== null))
      assert.equal(step.expectMissing, false, `${step.measure} lost its mark`);
    assert.deepEqual(
      memory.map((sample) => sample.iteration),
      [0, 1, 2, 3, 4, 5],
    );
    assert.equal(ALL_SCENARIOS.includes("soak-routes"), false);
  });

  it("runs the import first in the import variant, and every step reports its progress", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("import", { scenarios: ["push-settings"], variants: ["import"] }),
    );
    const { steps } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(
      [...new Set(steps.map((step) => `${step.scenario}/${step.variant}`))],
      ["import/import", "push-settings/import"],
    );
    const pushes = steps.filter((step) => step.scenario === "push-settings") as (StepRecord & {
      importProgress?: { running: boolean };
    })[];
    assert.ok(pushes.every((step) => step.importProgress?.running === true));
  });

  it("records the shared Library queries' counters with each step of a perf build", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("queries", { scenarios: ["push-settings"] }),
    );
    const { steps } = readResults(readFileSync(out, "utf8"));
    const queries = (steps as (StepRecord & { libraryQueries?: Record<string, unknown> })[]).map(
      (step) => step.libraryQueries,
    );
    assert.ok(queries.length > 0);
    assert.ok(queries.every((counters) => typeof counters?.["reads"] === "number"));
    assert.ok(queries.every((counters) => typeof counters?.["paused"] === "number"));
  });

  it("records what the playlists cost with each step while an import fills one", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("playlist-work", { scenarios: ["push-settings"], variants: ["import"] }),
    );
    const { steps } = readResults(readFileSync(out, "utf8"));
    const pushes = (
      steps as (StepRecord & {
        playlistWork?: Record<string, unknown>;
        importProgress?: Record<string, unknown>;
      })[]
    ).filter((step) => step.scenario === "push-settings");
    assert.ok(pushes.length > 0);
    assert.ok(pushes.every((step) => typeof step.playlistWork?.["decoded.affected"] === "number"));
    assert.ok(
      pushes.every((step) => typeof step.playlistWork?.["summarized.unrelated"] === "number"),
    );
    assert.ok(pushes.every((step) => typeof step.importProgress?.["progressShown"] === "number"));
  });

  it("records Search's index counters with each step of a perf build", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("search", { scenarios: ["search-typing"] }),
    );
    const { steps } = readResults(readFileSync(out, "utf8"));
    const search = (steps as (StepRecord & { search?: Record<string, unknown> })[]).map(
      (step) => step.search,
    );
    assert.ok(search.length > 0);
    assert.ok(search.every((counters) => typeof counters?.["prepared"] === "number"));
  });

  it("records a scenario it can't run and goes on", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("no-link", {
        importLink: null,
        scenarios: ["push-settings"],
        variants: ["import", "idle"],
      }),
    );
    const { errors, steps } = readResults(readFileSync(out, "utf8"));
    assert.equal(errors[0]?.scenario, "import");
    assert.match(errors[0]?.message ?? "", /importLink/);
    assert.ok(steps.some((step) => step.scenario === "push-settings"));
  });

  it("records push-artist as one it can't run when the fixture names no artist", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("no-artist", {
        config: { tabs: ["Home", "Library", "Playlists"], artist: null, playlist: null },
        scenarios: ["push-artist", "push-settings"],
      }),
    );
    const { errors, steps } = readResults(readFileSync(out, "utf8"));
    assert.equal(errors[0]?.scenario, "push-artist");
    assert.match(errors[0]?.message ?? "", /artist/);
    assert.ok(steps.some((step) => step.scenario === "push-settings"));
  });

  it("measures opening the named playlist and returning, including during an import", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("playlist", {
        config: { tabs: ["Home", "Library", "Playlists"], artist: null, playlist: "Favorites" },
        scenarios: ["push-playlist"],
        variants: ["idle", "import"],
      }),
    );
    const { run, steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.equal(run?.runner.playlist, "Favorites");
    for (const variant of ["idle", "import"]) {
      const measured = steps.filter(
        (step) => step.scenario === "push-playlist" && step.variant === variant,
      );
      assert.deepEqual(
        measured.map((step) => step.measure),
        ["push", "pop", "push", "pop"],
      );
      assert.ok(
        measured.every((step) => step.expectMissing === false && (step.responseMs ?? 0) > 0),
      );
    }
  });

  it("records a missing playlist fixture without preventing the other scenarios", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("no-playlist", {
        config: { tabs: ["Home", "Library", "Playlists"], artist: null, playlist: null },
        scenarios: ["push-playlist", "push-settings"],
      }),
    );
    const { errors, steps } = readResults(readFileSync(out, "utf8"));
    assert.equal(errors[0]?.scenario, "push-playlist");
    assert.match(errors[0]?.message ?? "", /--playlist/);
    assert.ok(steps.some((step) => step.scenario === "push-settings"));
    assert.ok(!steps.some((step) => step.scenario === "push-playlist"));
  });

  it("still measures frames, startup and memory without a perf build", async () => {
    const device = new FakeDevice({ perfBuild: false });
    const { out } = await runPerf(device, options("plain", { scenarios: ["push-settings"] }));
    const { run, steps } = readResults(readFileSync(out, "utf8"));
    assert.equal(run?.perfBuild, false);
    assert.ok(steps.length > 0);
    for (const step of steps) {
      assert.equal(step.responseMs, null);
      assert.ok(step.burstMs !== null);
    }
  });

  it("flings the named playlist in every baseline (#712)", async () => {
    const device = new FakeDevice();
    const { out } = await runPerf(device, options("scroll", { scenarios: ["scroll-playlist"] }));
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.deepEqual(
      summarize(steps).map((row) => row.key),
      ["scroll-playlist/idle/fling-up", "scroll-playlist/idle/fling-down"],
    );
    for (const step of steps) {
      assert.ok(step.touchAt !== null, "a fling is measured from its touch");
      assert.ok(step.frames.total > 120);
    }
    assert.ok(ALL_SCENARIOS.includes("scroll-playlist"));
  });

  it("skips through the whole Library played as the queue (#712)", async () => {
    const device = new FakeDevice();
    const { out } = await runPerf(device, options("skip-library", { scenarios: ["skip-library"] }));
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.deepEqual(
      summarize(steps).map((row) => row.key),
      ["skip-library/idle/next"],
    );
    for (const step of steps) assert.equal(step.expectMissing, false);
    assert.equal(device.queueLength, 12_345, "Songs' Play queues the whole Library");
  });

  it("finds each scenario's targets anew, as one label can sit in different places (Songs' and Now Playing's Play)", async () => {
    const device = new FakeDevice();
    await runPerf(device, options("targets", { scenarios: ["skip-library", "screen-off"] }));
    const taps = device.commands.filter((command) => command.startsWith("input tap"));
    // Songs' Play, in the list's head, then the transport's Play in Now Playing.
    assert.ok(taps.includes("input tap 240 550"));
    assert.ok(taps.includes("input tap 720 2570"));
    assert.equal(device.playing, true);
  });

  it("waits for a slow launch's screen when no idle wait covers it (--during-work, #2467)", async () => {
    const device = new FakeDevice({ blankDumpsAfterLaunch: 8 });
    const { out } = await runPerf(
      device,
      options("during-work-launch", { scenarios: ["tab-switch"], quietBeforeTouch: false }),
    );
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.ok(steps.some((step) => step.scenario === "tab-switch"));
  });

  it("never reads an earlier screen's dump when uiautomator fails to write a new one (#2246)", async () => {
    const device = new FakeDevice();
    await runPerf(device, options("stale-dump", { scenarios: ["queue"] }));
    const dumps = device.commands.filter((command) => command.includes("uiautomator dump"));
    assert.ok(dumps.length > 0);
    for (const dump of dumps) assert.match(dump, /^rm -f (\S+); uiautomator dump \1 /);
  });

  it("plays the saved queue before each scenario's steps with --playing, Now Playing closed again (#1559)", async () => {
    const device = new FakeDevice();
    const { out } = await runPerf(
      device,
      options("playing", { scenarios: ["tab-switch", "screen-off"], playing: true }),
    );
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.ok(steps.some((step) => step.scenario === "tab-switch"));
    assert.equal(device.playing, true);
    // The tab switches ran with music playing, the sheet closed before them.
    const taps = device.commands.filter((command) => command.startsWith("input tap"));
    assert.ok(taps.length > 0);
    const run = readResults(readFileSync(out, "utf8")).run;
    assert.equal(run?.runner.playing, true);
  });

  it("leaves the player paused without --playing", async () => {
    const device = new FakeDevice();
    await runPerf(device, options("paused", { scenarios: ["tab-switch"] }));
    assert.equal(device.playing, false);
  });

  it("counts JS wake-ups per minute with the screen off and music playing, apart from the return (#712)", async () => {
    const device = new FakeDevice();
    const { out } = await runPerf(
      device,
      options("screen-off", { scenarios: ["screen-off", "screen-off-lyrics"] }),
    );
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.deepEqual(
      summarize(steps).map((row) => row.key),
      ["screen-off/idle/screen-off", "screen-off-lyrics/idle/screen-off"],
    );
    for (const step of steps) {
      const wakeups = step.wakeups;
      assert.ok(wakeups !== undefined && wakeups !== null);
      assert.equal(wakeups.minutes, 5);
      assert.equal(wakeups.jsThread, "mqt_v_js");
      // The simulated app wakes its JS thread about twice a minute with the screen off. The
      // perf build's flush check (120 a minute) stays stopped while it is away.
      const js = wakeups.jsPerMinute ?? 0;
      assert.ok(js >= 2 && js < 3, `JS woke ${js} times a minute`);
      assert.ok(wakeups.processPerMinute >= js);
      // What rendered while away is reported apart from the catch-up on return.
      assert.ok((step.renders["away:js:player.playbackState"] ?? 0) > 0);
    }
    assert.ok(device.playing, "the soak plays music");
    // The second soak leaves Now Playing open on its lyrics.
    assert.equal(device.nowPlayingView, "lyrics");
    // Every window ends with the screen back on, so the next step and the run can go on.
    const sleeps = device.commands.filter((command) => command === "input keyevent KEYCODE_SLEEP");
    assert.equal(sleeps.length, 2 * 3, "one per iteration, warm-up included");
    assert.equal(device.screenOn, true);
    assert.equal(ALL_SCENARIOS.includes("screen-off"), false);
    assert.equal(ALL_SCENARIOS.includes("screen-off-lyrics"), false);
  });

  it("measures flings under the glass and an idle screen (the glass scenarios)", async () => {
    const device = new FakeDevice();
    const { out } = await runPerf(device, options("glass", { scenarios: GLASS_SCENARIOS }));
    const { steps, errors } = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(errors, []);
    assert.deepEqual(
      summarize(steps).map((row) => row.key),
      [
        "scroll-home/idle/fling-up",
        "scroll-home/idle/fling-down",
        "scroll-songs/idle/fling-up",
        "scroll-songs/idle/fling-down",
        "idle-home/idle/idle",
        "scroll-queue/idle/fling-up",
        "scroll-queue/idle/fling-down",
      ],
    );
    // A fling is a swipe across the middle of the screen, clear of the chrome at the bottom.
    assert.ok(device.commands.includes("input swipe 720 2184 720 936 120"));
    assert.ok(device.commands.includes("input swipe 720 936 720 2184 120"));
    for (const step of steps.filter((one) => one.measure.startsWith("fling"))) {
      assert.ok(step.touchAt !== null, "a fling is measured from its touch");
      assert.ok(step.frames.total > 120, "a fling renders more frames than gfxinfo keeps");
      assert.ok(step.frameParts.issueMs.frames > 0, "and splits the kept ones into their parts");
    }
    // Up Next flings over the tabs and their glass, which settled-open Now Playing hides (#721).
    const queueOpened = device.commands.lastIndexOf("input tap 1170 2870");
    assert.ok(queueOpened > 0, "the last scenario opens Now Playing's Queue");
    assert.ok(device.commands.slice(queueOpened).includes("input swipe 720 2184 720 936 120"));
    const idle = steps.filter((one) => one.scenario === "idle-home");
    assert.ok(idle.length > 0);
    for (const step of idle) assert.equal(step.frames.total, 0, "an idle screen draws nothing");
  });

  it("launches every time with the glass probe asked for, and records it", async () => {
    const device = new FakeDevice();
    const { out } = await runPerf(
      device,
      options("probe", { scenarios: ["push-settings"], glass: "off" }),
    );
    const { run } = readResults(readFileSync(out, "utf8"));
    assert.equal(run?.runner.glass, "off");
    assert.equal(run?.app?.["glass.probe"], "off");
    const launches = device.commands.filter((command) => command.startsWith("am start -W"));
    assert.ok(launches.length > 1);
    for (const launch of launches) assert.match(launch, / --es wave\.perf\.glass off\b/);
  });

  it("launches the launcher component by name, where the package alone resolves nothing", async () => {
    // An emulator whose data holds several enabled launcher-icon aliases: `am start -p` fails.
    const device = new FakeDevice({ launcherByPackageFails: true });
    const { out } = await runPerf(device, options("aliases", { scenarios: ["push-settings"] }));
    const results = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(results.errors, []);
    const launches = device.commands.filter((command) => command.startsWith("am start -W"));
    assert.ok(launches.length > 0);
    for (const launch of launches)
      assert.match(launch, / -n dev\.leoperez\.wave\/\.LauncherIcon_teal_ember\b/);
  });

  it("goes on when a cold launch outlasts am start's wait but Wave comes up", async () => {
    const lines: string[] = [];
    const { out } = await runPerf(
      new FakeDevice({ coldLaunchTimesOut: true }),
      options("slow-launch", { scenarios: ["push-settings"], log: (line) => lines.push(line) }),
    );
    const results = readResults(readFileSync(out, "utf8"));
    assert.deepEqual(results.errors, []);
    assert.ok(results.steps.some((step) => step.scenario === "push-settings"));
    assert.ok(lines.some((line) => /outlasted am start/.test(line)));
  });

  it("stops before measuring when the app didn't take the glass probe", async () => {
    await assert.rejects(
      runPerf(
        new FakeDevice({ ignoresGlassProbe: true }),
        options("probe-ignored", { scenarios: ["push-settings"], glass: "off" }),
      ),
      /glass probe "off".*live/,
    );
  });

  it("refuses a glass probe on an APK that isn't a perf build", async () => {
    await assert.rejects(
      runPerf(
        new FakeDevice({ perfBuild: false }),
        options("probe-plain", { scenarios: ["push-settings"], glass: "blur" }),
      ),
      /perf build/,
    );
  });

  it("captures a Perfetto trace per scenario when asked", async () => {
    const { out } = await runPerf(
      new FakeDevice(),
      options("trace", {
        scenarios: ["push-settings"],
        perfetto: { dir: join(dir, "traces"), config: "duration_ms: 1000" },
      }),
    );
    const { traces } = readResults(readFileSync(out, "utf8"));
    assert.equal(traces.length, 1);
    assert.ok(readFileSync(traces[0]?.file ?? "", "utf8").length > 0);
  });
});

it("replays a playlist hold from the Playlists tab without skipping the scenario", async () => {
  const { out } = await runPerf(
    new FakeDevice(),
    options("hold-playlist", { scenarios: ["hold-playlist"] }),
  );
  const { errors, steps } = readResults(readFileSync(out, "utf8"));
  assert.deepEqual(errors, []);
  assert.deepEqual(
    steps.map((s) => s.measure),
    ["menu", "menu"],
  );
});

it("pairs the native selection command with the selected list commit", async () => {
  const { out } = await runPerf(
    new FakeDevice(),
    options("select-playlist", { scenarios: ["select-playlist"] }),
  );
  const { errors, steps } = readResults(readFileSync(out, "utf8"));
  assert.deepEqual(errors, []);
  assert.deepEqual(
    steps.filter((s) => s.measure === "select").map((s) => s.selectionLatencyMs),
    [15, 15],
  );
});

describe("an edge drag (#2415)", () => {
  it("puts the finger down, moves it to the edge in steps, holds it there, then lifts it", () => {
    // A 2400 px screen at 2.625 px a dp: 40 dp above its bottom is y 2295.
    assert.equal(
      edgeDragCommand({ x: 477, y: 714 }, 2400, 2.625, 40, 3_000),
      [
        "input motionevent DOWN 477 714",
        "sleep 0.45",
        "input motionevent MOVE 477 978",
        "input motionevent MOVE 477 1241",
        "input motionevent MOVE 477 1505",
        "input motionevent MOVE 477 1768",
        "input motionevent MOVE 477 2032",
        "input motionevent MOVE 477 2295",
        "sleep 3",
        "input motionevent UP 477 2295",
      ].join("; "),
    );
  });
});

it("writes frame diagnostics only on request from each recorded step's own read", async () => {
  class Tagged extends FakeDevice {
    reads = 0;
    override async shell(command: string, input?: string) {
      if (!command.endsWith(" framestats")) return super.shell(command, input);
      return `Window: Private Track
---PROFILEDATA---
FrameTimelineVsyncId,IntendedVsync,FrameCompleted,
${++this.reads},100,0,
---PROFILEDATA---`;
    }
  }
  const plain = new Tagged();
  const traced = new Tagged();
  const config = {
    scenarios: ["push-settings"],
    iterations: 1,
    label: "PrivateTrack",
    perfetto: { dir: join(dir, "frames"), config: "duration_ms: 1000" },
  };
  const normal = await runPerf(plain, options("frames-off", config));
  assert.equal(existsSync(normal.out + ".frames.jsonl"), false);
  const { out } = await runPerf(
    traced,
    options("frames-on", { ...config, frameDiagnostics: true }),
  );
  assert.equal(traced.reads, plain.reads);
  const steps = readResults(readFileSync(out, "utf8")).steps;
  assert.equal(steps.length, 2);
  const data = readFileSync(out + ".frames.jsonl", "utf8");
  assert.doesNotMatch(data, /Private\s?Track|Radiohead|PROFILEDATA/);
  const entries = data
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(
    entries.map((e) => [e.scenario, e.iteration, e.index]),
    steps.map((s) => [s.scenario, s.iteration, s.index]),
  );
  assert.deepEqual(
    entries.map((e) => e.blocks[0].rows[0].token),
    [String(plain.reads - 1), String(plain.reads)],
  );
  assert.deepEqual(
    steps.map((s) => s.frames),
    readResults(readFileSync(normal.out, "utf8")).steps.map((s) => s.frames),
  );
});
