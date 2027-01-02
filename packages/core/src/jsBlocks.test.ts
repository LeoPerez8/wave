import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  PAUSE_HEARD_MS,
  SUSPENSION_HEARD_MS,
  UNSEEN_WORK,
  createJsBlockLog,
  suspendedMs,
  type CountedBlock,
} from "./index.ts";

const setup = (screen: string | null = "/search") => {
  const lines: string[] = [];
  let shown = screen;
  const log = createJsBlockLog({ write: (line) => lines.push(line), screen: () => shown });
  // Past startup: the app settled its first screen before these blocks.
  log.firstSettled(0);
  return { log, lines, show: (next: string | null) => (shown = next) };
};

describe("a JS block over 50 ms while a screen is shown writes one line", () => {
  test("a background slice past 50 ms names its work, the screen and its duration", () => {
    const { log, lines } = setup();
    log.sliceRan("Magic Queue batch", 1000, 312);
    assert.deepEqual(lines, ["JS blocked 312 ms on /search by Magic Queue batch"]);
  });

  test("a slice within 50 ms writes nothing", () => {
    const { log, lines } = setup();
    log.sliceRan("scan", 1000, 50);
    assert.deepEqual(lines, []);
  });

  test("the long task the runtime reports for an already logged slice adds no second line", () => {
    const { log, lines } = setup();
    log.sliceRan("sync", 1000, 120);
    log.longTask(995, 130);
    assert.equal(lines.length, 1);
  });

  test("a long task inside a short slice is put down to that slice's work", () => {
    const { log, lines } = setup();
    log.sliceRan("scan", 2000, 7);
    log.longTask(1990, 80);
    assert.deepEqual(lines, ["JS blocked 80 ms on /search by scan"]);
  });

  test("a long task no slice ran in names the screen's own work", () => {
    const { log, lines } = setup("/");
    log.sliceRan("scan", 100, 7);
    log.longTask(5000, 1500);
    assert.deepEqual(lines, ["JS blocked 1.5 s on / by unseen work (a native callback or GC)"]);
  });

  test("a long task starting on a turn the scheduler gave is put down to that turn's work", () => {
    const { log, lines } = setup();
    log.turnTaken("sync", 3000);
    log.longTask(3000, 240);
    assert.deepEqual(lines, ["JS blocked 240 ms on /search by sync"]);
  });

  test("with no screen shown (Wave in the background), nothing is written", () => {
    const { log, lines } = setup(null);
    log.sliceRan("Magic Queue batch", 0, 900);
    log.longTask(5000, 900);
    assert.deepEqual(lines, []);
  });
});

describe("a long task names the work still running in it", () => {
  test("work that began before the task and hasn't ended names it, though no slice ran then", () => {
    const { log, lines } = setup();
    const end = log.workBegan("DJ opening", 1000);
    log.longTask(1400, 90);
    end(1600);
    assert.deepEqual(lines, ["JS blocked 90 ms on /search by DJ opening"]);
  });

  test("work that ended before the task doesn't name it", () => {
    const { log, lines } = setup();
    log.workBegan("DJ opening", 1000)(1200);
    log.longTask(1400, 90);
    assert.deepEqual(lines, [
      "JS blocked 90 ms on /search by unseen work (a native callback or GC)",
    ]);
  });

  test("of two running works, the one begun last names it", () => {
    const { log, lines } = setup();
    log.workBegan("Search index", 1000);
    log.workBegan("Stats page", 1100);
    log.longTask(1400, 90);
    assert.deepEqual(lines, ["JS blocked 90 ms on /search by Stats page"]);
  });

  test("a slice inside the task beats the running work around it", () => {
    const { log, lines } = setup();
    log.workBegan("Search index", 1000);
    log.sliceRan("scan", 1410, 4);
    log.longTask(1400, 90);
    assert.deepEqual(lines, ["JS blocked 90 ms on /search by scan"]);
  });

  test("a turn's work stays running after the turn, while its awaited reads answer", () => {
    const { log, lines } = setup();
    log.turnTaken("Genre pages", 1000);
    log.longTask(1150, 70);
    assert.deepEqual(lines, ["JS blocked 70 ms on /search by Genre pages"]);
  });

  test("a second after its turn, with nothing ended, a turn's work no longer names blocks", () => {
    const { log, lines } = setup();
    log.turnTaken("Genre pages", 1000);
    log.longTask(3000, 70);
    assert.deepEqual(lines, [
      "JS blocked 70 ms on /search by unseen work (a native callback or GC)",
    ]);
  });

  test("a turn held for its own task alone names that task and no block after it (#1449)", () => {
    const { log, lines } = setup();
    // The DJ mood lookup names its continuations as slices, so its turn keeps no window.
    log.turnTaken("DJ mood lookup: ISRCs", 1000, 0);
    log.longTask(990, 60);
    log.longTask(1150, 70);
    assert.deepEqual(lines, [
      "JS blocked 60 ms on /search by DJ mood lookup: ISRCs",
      "JS blocked 70 ms on /search by unseen work (a native callback or GC)",
    ]);
  });

  test("its continuation, run as a slice, still names the block it held (#1449)", () => {
    const { log, lines } = setup();
    log.turnTaken("DJ mood lookup: ISRCs", 1000, 0);
    log.sliceRan("DJ mood lookup: ISRCs", 1500, 12);
    log.longTask(1490, 80);
    assert.deepEqual(lines, ["JS blocked 80 ms on /search by DJ mood lookup: ISRCs"]);
  });
});

describe("a long task before the first screen settles is startup's", () => {
  test("with nothing named running, it logs as startup", () => {
    const lines: string[] = [];
    const log = createJsBlockLog({ write: (line) => lines.push(line), screen: () => "/" });
    log.longTask(100, 400);
    log.firstSettled(900);
    log.longTask(1000, 400);
    assert.deepEqual(lines, [
      "JS blocked 400 ms on / by startup",
      "JS blocked 400 ms on / by unseen work (a native callback or GC)",
    ]);
  });

  test("with a startup step begun, it names the latest step begun before the block ended", () => {
    const lines: string[] = [];
    const log = createJsBlockLog({ write: (line) => lines.push(line), screen: () => "/" });
    log.startupStep("first mount's effects", 50);
    log.startupStep("waiting for Home's content", 300);
    log.startupStep("later step", 600);
    log.longTask(100, 400);
    assert.deepEqual(lines, ["JS blocked 400 ms on / by startup (waiting for Home's content)"]);
  });

  test("after the first screen settles, a startup step names nothing", () => {
    const lines: string[] = [];
    const log = createJsBlockLog({ write: (line) => lines.push(line), screen: () => "/" });
    log.startupStep("waiting for Home's content", 50);
    log.firstSettled(90);
    log.longTask(100, 400);
    assert.deepEqual(lines, ["JS blocked 400 ms on / by unseen work (a native callback or GC)"]);
  });

  test("named work running then still names it", () => {
    const lines: string[] = [];
    const log = createJsBlockLog({ write: (line) => lines.push(line), screen: () => "/" });
    log.workBegan("player restore", 50);
    log.longTask(100, 400);
    assert.deepEqual(lines, ["JS blocked 400 ms on / by player restore"]);
  });
});

describe("a long task names the screen or section rendering in it", () => {
  test("a render span inside the task names it, though named work was running", () => {
    const { log, lines } = setup("/settings");
    log.workBegan("scan", 0);
    log.renderRan("Settings", 1000, 200);
    log.longTask(995, 210);
    assert.deepEqual(lines, ["JS blocked 210 ms on /settings by rendering Settings"]);
  });

  test("of nested renders, the innermost that holds most of it names it", () => {
    const { log, lines } = setup("/");
    log.renderRan("HomeSection(recent)", 1005, 4);
    log.renderRan("HomeSection(mixes)", 1010, 240);
    log.renderRan("Home", 1000, 300);
    log.longTask(1000, 310);
    assert.deepEqual(lines, ["JS blocked 310 ms on / by rendering HomeSection(mixes)"]);
  });

  test("a screen whose cost is spread over its sections names the screen", () => {
    const { log, lines } = setup("/");
    log.renderRan("HomeSection(a)", 1000, 100);
    log.renderRan("HomeSection(b)", 1100, 100);
    log.renderRan("HomeSection(c)", 1200, 100);
    log.renderRan("Home", 1000, 300);
    log.longTask(1000, 310);
    assert.deepEqual(lines, ["JS blocked 310 ms on / by rendering Home"]);
  });

  test("of sibling renders, the one that held most of it names it", () => {
    const { log, lines } = setup("/");
    log.renderRan("Home", 1000, 100);
    log.renderRan("Settings", 1100, 60);
    log.longTask(1000, 170);
    assert.deepEqual(lines, ["JS blocked 170 ms on / by rendering Home"]);
  });

  test("a section beside its screen's render, not inside it, doesn't name it", () => {
    const { log, lines } = setup("/");
    log.renderRan("HomeSection(recent)", 900, 160);
    log.renderRan("Home", 1000, 150);
    log.longTask(1000, 160);
    assert.deepEqual(lines, ["JS blocked 160 ms on / by rendering Home"]);
  });

  test("the render is weighed against the slice that held most of the task, not the latest", () => {
    const { log, lines } = setup("/search");
    log.sliceRan("scan", 1000, 45);
    log.renderRan("Search", 1050, 40);
    log.sliceRan("sync", 1150, 5);
    log.longTask(1000, 170);
    assert.deepEqual(lines, ["JS blocked 170 ms on /search by scan"]);
  });

  test("a render that holds more of the task than a slice beats the slice", () => {
    const { log, lines } = setup("/search");
    log.sliceRan("scan", 1100, 7);
    log.renderRan("Search", 1000, 200);
    log.longTask(1000, 210);
    assert.deepEqual(lines, ["JS blocked 210 ms on /search by rendering Search"]);
  });

  test("a slice that holds more of the task than a render beats the render", () => {
    const { log, lines } = setup("/search");
    log.renderRan("Search", 1000, 5);
    log.sliceRan("scan", 1010, 45);
    log.longTask(1000, 60);
    assert.deepEqual(lines, ["JS blocked 60 ms on /search by scan"]);
  });

  test("a frozen screen shown again without a render names it as shown again (#1490)", () => {
    const { log, lines } = setup("/playlists");
    log.shownAgain("tab:playlists", 1040, 150);
    log.longTask(1000, 190);
    assert.deepEqual(lines, ["JS blocked 190 ms on /playlists by showing tab:playlists again"]);
  });

  test("a render span alone writes nothing: only the runtime's long task says the thread was held", () => {
    const { log, lines } = setup("/");
    log.renderRan("Home", 1000, 400);
    assert.deepEqual(lines, []);
  });
});

describe("a long task that spans Wave leaving the screen is a pause, not a block (#1446)", () => {
  /** A block log whose judgments wait on a timer the test runs by hand. */
  const paused = (screen: string | null = "/") => {
    const lines: string[] = [];
    const timers: (() => void)[] = [];
    let shown = screen;
    const log = createJsBlockLog({
      write: (line) => lines.push(line),
      screen: () => shown,
      later: (ms, run) => {
        assert.equal(ms, PAUSE_HEARD_MS);
        timers.push(run);
      },
    });
    log.firstSettled(0);
    const run = () => {
      for (const timer of timers.splice(0)) timer();
    };
    return { log, lines, run, show: (next: string | null) => (shown = next) };
  };

  test("a task held across a trip to the background, heard once it ended, is marked paused", () => {
    const { log, lines, run } = paused("/");
    log.turnTaken("Home mix inputs", 1000);
    // Wave left at about 1100 and came back 42 s later; JS hears both only after the task.
    log.left(43_810);
    log.returned(43_812);
    log.longTask(1000, 42_800);
    run();
    assert.deepEqual(lines, [
      "JS paused 42.8 s on / (Wave left the screen meanwhile); not a block",
    ]);
  });

  test("the app state heard after the long task's report, within the grace, still marks it", () => {
    const { log, lines, run } = paused("/");
    log.longTask(1000, 7300);
    log.left(8310);
    log.returned(8320);
    run();
    assert.deepEqual(lines, ["JS paused 7.3 s on / (Wave left the screen meanwhile); not a block"]);
  });

  test("a task that began in the background and ended after the return is marked paused", () => {
    const { log, lines, run } = paused("/");
    log.left(500);
    log.longTask(1000, 5000);
    log.returned(6010);
    run();
    assert.deepEqual(lines, ["JS paused 5.0 s on / (Wave left the screen meanwhile); not a block"]);
  });

  test("a block with Wave on screen throughout is written as before, once the grace passed", () => {
    const { log, lines, run } = paused("/search");
    log.left(100);
    log.returned(200);
    log.sliceRan("scan", 1000, 7);
    log.longTask(1000, 300);
    assert.deepEqual(lines, []);
    // Leaving well after the block ended doesn't make it a pause.
    log.left(1300 + PAUSE_HEARD_MS + 1);
    run();
    assert.deepEqual(lines, ["JS blocked 300 ms on /search by scan"]);
  });

  test("the block names the screen shown when it was reported, not when it was judged", () => {
    const { log, lines, run, show } = paused("/search");
    log.longTask(1000, 120);
    show("/library");
    run();
    assert.deepEqual(lines, [
      "JS blocked 120 ms on /search by unseen work (a native callback or GC)",
    ]);
  });

  test("a render that follows the lookup's turn is named as the render, though its commit came after the long task's report (#1449)", () => {
    const { log, lines, run } = paused("/");
    log.turnTaken("DJ mood lookup: ISRCs", 1000);
    // HomeContent rendered from 1200 in one task; its commit's layout effects ran in the next,
    // after the runtime had already reported the long task.
    log.longTask(1200, 140);
    log.renderRan("HomeContent", 1200, 160);
    run();
    assert.deepEqual(lines, ["JS blocked 140 ms on / by rendering HomeContent"]);
  });

  test("a render reported after the grace doesn't rename a block already written", () => {
    const { log, lines, run } = paused("/");
    log.turnTaken("DJ mood lookup: ISRCs", 1000);
    log.longTask(1200, 140);
    run();
    log.renderRan("HomeContent", 1200, 160);
    assert.deepEqual(lines, ["JS blocked 140 ms on / by DJ mood lookup: ISRCs"]);
  });

  test("a slice over 50 ms that spans a pause is marked paused too", () => {
    const { log, lines, run } = paused("/");
    log.sliceRan("scan", 1000, 7300);
    log.left(8310);
    log.returned(8320);
    run();
    assert.deepEqual(lines, ["JS paused 7.3 s on / (Wave left the screen meanwhile); not a block"]);
  });

  test("its long task then adds no line of its own", () => {
    const { log, lines, run } = paused("/");
    log.sliceRan("scan", 1000, 7300);
    log.left(8310);
    log.returned(8320);
    log.longTask(995, 7310);
    run();
    assert.equal(lines.length, 1);
  });
});

describe("a block is logged once, however many slices ran before its long task came (#1432)", () => {
  /** Short slices from [at] on, more than any fixed count of kept slices. */
  const manySlices = (log: ReturnType<typeof setup>["log"], at: number) => {
    for (let i = 0; i < 40; i++) log.sliceRan("Library finder", at + i * 9, 6);
  };

  test("a logged slice's long task, reported after many other slices, adds no line", () => {
    const { log, lines } = setup();
    log.sliceRan("kept play totals", 1000, 117);
    manySlices(log, 1120);
    log.longTask(999, 118);
    assert.deepEqual(lines, ["JS blocked 117 ms on /search by kept play totals"]);
  });

  test("nor does a turn's work give it a second line of the same name", () => {
    const { log, lines } = setup();
    log.turnTaken("startup downloads", 990);
    log.sliceRan("startup downloads", 1000, 268);
    manySlices(log, 1270);
    log.longTask(998, 270);
    assert.deepEqual(lines, ["JS blocked 268 ms on /search by startup downloads"]);
  });

  test("a short slice still names its long task after many other slices", () => {
    const { log, lines } = setup();
    log.sliceRan("scan", 2000, 7);
    manySlices(log, 2100);
    log.longTask(1990, 80);
    assert.deepEqual(lines, ["JS blocked 80 ms on /search by scan"]);
  });

  test("a paused slice's long task, judged after many other slices, adds no line", () => {
    const lines: string[] = [];
    const timers: (() => void)[] = [];
    const log = createJsBlockLog({
      write: (line) => lines.push(line),
      screen: () => "/library/songs",
      later: (_ms, run) => timers.push(run),
    });
    log.firstSettled(0);
    log.sliceRan("Home mix inputs", 1000, 135);
    log.left(1200);
    log.longTask(998, 138);
    manySlices(log, 1210);
    log.returned(40_000);
    for (const timer of timers.splice(0)) timer();
    assert.deepEqual(lines, [
      "JS paused 135 ms on /library/songs (Wave left the screen meanwhile); not a block",
    ]);
  });
});

describe("only work started during startup is named as startup's (#1432)", () => {
  test("a startup piece that gets its turn soon after the first screen settled is startup's", () => {
    const { log } = setup();
    assert.equal(log.startupWork("downloads", 4000), "startup downloads");
  });

  test("one whose turn comes before the first screen settled is startup's too", () => {
    const log = createJsBlockLog({ write: () => {}, screen: () => "/" });
    assert.equal(log.startupWork("backgroundFill", 90_000), "startup backgroundFill");
  });

  test("one whose turn comes minutes later goes by its own name", () => {
    const { log } = setup();
    assert.equal(log.startupWork("downloads", 5 * 60_000), "downloads");
    assert.equal(log.startupWork("backgroundFill", 5 * 60_000), "backgroundFill");
  });

  test("its blocks then say so", () => {
    const { log, lines } = setup();
    const name = log.startupWork("downloads", 300_000);
    log.turnTaken(name, 300_000);
    log.longTask(300_100, 268);
    assert.deepEqual(lines, ["JS blocked 268 ms on /search by downloads"]);
  });
});

describe("a long task no named work held says which kind of work it was (#1531)", () => {
  test("one React committed a render in names it as an untimed render", () => {
    const { log, lines } = setup("/library");
    log.committed(1080);
    log.longTask(1000, 90);
    assert.deepEqual(lines, ["JS blocked 90 ms on /library by rendering untimed components"]);
  });

  test("one React ran a render's effects in, after a render in an earlier task, names the effects", () => {
    const { log, lines } = setup("/library");
    log.committed(900);
    log.effectsRan(1085);
    log.longTask(1000, 90);
    assert.deepEqual(lines, ["JS blocked 90 ms on /library by running effects after a render"]);
  });

  test("of a render and its effects in one task, the one that held more of it names it", () => {
    const { log, lines } = setup("/");
    log.committed(1020);
    log.effectsRan(1110);
    log.longTask(1000, 120);
    log.committed(2090);
    log.effectsRan(2100);
    log.longTask(2000, 110);
    assert.deepEqual(lines, [
      "JS blocked 120 ms on / by running effects after a render",
      "JS blocked 110 ms on / by rendering untimed components",
    ]);
  });

  test("a timer, a native event's listeners or an Effect run that held it names it", () => {
    const { log, lines } = setup();
    log.entryRan("handling native event onJobsChanged", 1000, 85);
    log.longTask(1000, 90);
    assert.deepEqual(lines, ["JS blocked 90 ms on /search by handling native event onJobsChanged"]);
  });

  test("a render after an Effect run in the same task names it when it held more of the task", () => {
    const { log, lines } = setup();
    log.entryRan("running an Effect", 1000, 30);
    log.committed(1120);
    log.longTask(1000, 125);
    assert.deepEqual(lines, ["JS blocked 125 ms on /search by rendering untimed components"]);
  });

  test("and the Effect run names it when it held more", () => {
    const { log, lines } = setup();
    log.entryRan("running an Effect", 1000, 100);
    log.committed(1120);
    log.longTask(1000, 125);
    assert.deepEqual(lines, ["JS blocked 125 ms on /search by running an Effect"]);
  });

  test("a render committed inside a timer's own callback is the timer's", () => {
    const { log, lines } = setup();
    log.entryRan("running a timer", 1000, 120);
    log.committed(1110);
    log.longTask(1000, 125);
    assert.deepEqual(lines, ["JS blocked 125 ms on /search by running a timer"]);
  });

  test("named work still beats the kind", () => {
    const { log, lines } = setup();
    log.entryRan("running a timer", 1000, 120);
    log.committed(1121);
    log.renderRan("MiniPlayer", 1000, 121);
    log.sliceRan("scan", 1300, 4);
    log.longTask(1000, 125);
    log.longTask(1290, 125);
    assert.deepEqual(lines, [
      "JS blocked 125 ms on /search by rendering MiniPlayer",
      "JS blocked 125 ms on /search by scan",
    ]);
  });

  test("one a touch began or ended in, with nothing else seen, names the touch's handlers", () => {
    const { log, lines } = setup();
    log.touched(1010);
    log.longTask(1000, 90);
    assert.deepEqual(lines, ["JS blocked 90 ms on /search by handling a touch"]);
  });

  test("one nothing was seen in says so, and never 'no background work'", () => {
    const { log, lines } = setup();
    log.touched(500);
    log.committed(900);
    log.longTask(1000, 90);
    assert.deepEqual(lines, [
      "JS blocked 90 ms on /search by unseen work (a native callback or GC); 500 ms after a touch",
    ]);
  });
});

describe("a block's detail, and the blocks only counted (#3390)", () => {
  const detailed = (rendered = (_root: unknown): string | null => null) => {
    const lines: string[] = [];
    const counted: CountedBlock[] = [];
    const later: (() => void)[] = [];
    const log = createJsBlockLog({
      write: (line) => lines.push(line),
      screen: () => "/album/12",
      place: () => "/album/[id]",
      tally: (block) => counted.push(block),
      doing: () => "push",
      rendered,
      later: (_ms, run) => later.push(run),
    });
    log.firstSettled(0);
    const judge = () => later.splice(0).forEach((run) => run());
    return { log, lines, counted, judge };
  };

  test("under 100 ms a block is counted by its screen's pattern, with no line", () => {
    const { log, lines, counted, judge } = detailed();
    log.renderRan("SongList", 5000, 90);
    log.longTask(5000, 90);
    log.touched(6000);
    log.entryRan("running a timer", 6500, 60);
    log.longTask(6500, 60);
    judge();
    assert.deepEqual(lines, []);
    assert.deepEqual(counted, [
      { durationMs: 90, screen: "/album/[id]", work: "rendering SongList", nearTouch: false },
      { durationMs: 60, screen: "/album/[id]", work: "running a timer", nearTouch: true },
    ]);
  });

  test("from 100 ms its line says what was going on and how near a touch was", () => {
    const { log, lines, counted, judge } = detailed();
    log.touched(4880);
    log.entryRan("running a timer", 5000, 100);
    log.longTask(5000, 100);
    judge();
    log.entryRan("running a timer", 9000, 200);
    log.longTask(9000, 200);
    // The finger went down during the block: JS hears it right after.
    log.touched(9203);
    judge();
    assert.deepEqual(counted, []);
    assert.deepEqual(lines, [
      "JS blocked 100 ms on /album/12 by running a timer; 120 ms after a touch; during push",
      "JS blocked 200 ms on /album/12 by running a timer; a touch waited for it; during push",
    ]);
  });

  test("an untimed render names the components of its last commit, asked only after a long block", () => {
    const asked: unknown[] = [];
    const { log, lines, judge } = detailed((root) => {
      asked.push(root);
      return "StatsPage > Chart, Row";
    });
    log.committed(1080, "short");
    log.longTask(1000, 90);
    log.committed(5140, "long");
    log.longTask(5000, 150);
    // The tree no longer shows a block's render once another commit follows it.
    log.committed(7140, "earlier");
    log.committed(7300, "later");
    log.longTask(7000, 150);
    judge();
    assert.deepEqual(asked, ["long"]);
    assert.deepEqual(lines, [
      "JS blocked 150 ms on /album/12 by rendering untimed components: StatsPage > Chart, Row; during push",
      "JS blocked 150 ms on /album/12 by rendering untimed components; during push",
    ]);
  });

  test("a busy stretch past the first slots keeps every recent span", () => {
    const { log, lines, judge } = detailed();
    log.sliceRan("scan", 1000, 30);
    for (let at = 0; at < 1000; at++) log.sliceRan("sync", 1200 + at, 1);
    log.longTask(1000, 150);
    judge();
    assert.deepEqual(lines, ["JS blocked 150 ms on /album/12 by scan; during push"]);
  });
});

describe("a long task in which no thread of Wave's ran is a pause, not a block (#2735)", () => {
  const suspendable = (pausedMs: (from: number, to: number) => number) => {
    const lines: string[] = [];
    const log = createJsBlockLog({
      write: (line) => lines.push(line),
      screen: () => "/",
      pausedMs,
    });
    log.firstSettled(0);
    return { log, lines };
  };

  test("the process suspended with Home shown isn't put down to the work whose turn came last", () => {
    const { log, lines } = suspendable((from, to) => {
      assert.deepEqual([from, to], [1000, 34_900]);
      return 32_900;
    });
    log.turnTaken("release date lookup", 1000);
    log.longTask(1000, 33_900);
    assert.deepEqual(lines, [
      "JS paused 32.9 s on / during release date lookup (Android suspended Wave meanwhile); not a block",
      // What the watchdog can't prove was a pause stays a block.
      "JS blocked 1.0 s on / by release date lookup",
    ]);
  });

  test("work before a suspension stays a block, and a slice says both too", () => {
    const { log, lines } = suspendable(() => 10_000);
    log.longTask(1000, 14_000);
    log.sliceRan("scan", 20_000, 10_040);
    assert.deepEqual(lines, [
      `JS paused 10.0 s on / during ${UNSEEN_WORK} (Android suspended Wave meanwhile); not a block`,
      `JS blocked 4.0 s on / by ${UNSEEN_WORK}`,
      "JS paused 10.0 s on / during scan (Android suspended Wave meanwhile); not a block",
    ]);
  });

  test("a pause never takes more than the block, nor less than the watchdog can tell", () => {
    assert.equal(
      suspendedMs(1000, 5000, () => 9000),
      5000,
    );
    assert.equal(
      suspendedMs(1000, 5000, () => SUSPENSION_HEARD_MS - 1),
      0,
    );
    assert.equal(suspendedMs(1000, 5000, undefined), 0);
  });

  test("a long task the rest of Wave ran through is still a block, whole", () => {
    const { log, lines } = suspendable(() => 1600);
    log.turnTaken("release date lookup", 1000);
    log.longTask(1000, 33_900);
    assert.deepEqual(lines, ["JS blocked 33.9 s on / by release date lookup"]);
  });

  test("a block too short for the watchdog to judge isn't asked about", () => {
    const { log, lines } = suspendable(() => assert.fail("asked"));
    log.sliceRan("scan", 1000, 1400);
    assert.deepEqual(lines, ["JS blocked 1.4 s on / by scan"]);
  });
});
