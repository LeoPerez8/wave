import assert from "node:assert/strict";
import { test } from "node:test";
import { createInteractionCounter } from "@wave/core";
import {
  createTimingSession,
  type InteractionStamp,
  type TimingTransition,
} from "./timingSession.ts";

const setup = (
  context: () => { background: readonly string[]; offline: boolean } = () => ({
    background: [],
    offline: false,
  }),
  /** Slow tap lines wait for late JS blocks until `waited`; otherwise they're written at once. */
  {
    deferred = false,
    counting = false,
    folds = false,
  }: { deferred?: boolean; counting?: boolean; folds?: boolean } = {},
) => {
  let now = 0;
  let wall = new Date(2026, 9, 22, 14, 2).getTime();
  const lines: string[] = [];
  const attempts: InteractionStamp[] = [];
  const events: string[] = [];
  const timers: (() => void)[] = [];
  const interactions = createInteractionCounter(() => now);
  const session = createTimingSession({
    ...(counting ? { interactions } : {}),
    folds,
    counted: (since) => (folds ? [`Counted since ${since === wall ? "now" : "then"}`] : []),
    attempt: (event) => attempts.push(event),
    now: () => now,
    wallNow: () => wall,
    write: (line) => lines.push(line),
    context,
    build: () => ({ version: "test", commit: "abc1234" }),
    later: (_ms, run) => (deferred ? timers.push(run) : run()),
  });
  session.onTransition((event) => events.push(`${event.id}:${event.phase}`));
  return {
    session,
    interactions,
    lines,
    events,
    attempts,
    at: (time: number) => {
      now = time;
    },
    wallAt: (time: number) => {
      wall = time;
    },
    wall: () => wall,
    /** The slow tap lines' wait for late JS blocks runs out. */
    waited: () => {
      for (const timer of timers.splice(0)) timer();
    },
  };
};

test("settled needs transition end AND content drawn, in either order, only once", () => {
  for (const contentFirst of [true, false]) {
    const { session, at, events, lines } = setup();
    const id = session.begin("push", "/artist/12");
    at(20);
    session.response(id);
    at(30);
    session.frame(id);
    at(40);
    (contentFirst ? session.content : session.end)(id);
    assert.equal(session.isSettled(), false);
    at(50);
    (contentFirst ? session.end : session.content)(id);
    assert.equal(session.isSettled(), true);
    assert.deepEqual(events, [`${id}:start`, `${id}:settled`]);
    session.end(id);
    session.content(id);
    assert.equal(events.length, 2);
    assert.deepEqual(lines, []);
  }
});

test("superseding a transition cancels its counters and ignores stale draw/end callbacks", () => {
  const { session, at, events, lines } = setup();
  const first = session.begin("push", "/first");
  at(10);
  const last = session.begin("tab", "/last");
  session.response(first);
  session.frame(first);
  session.content(first);
  session.end(first);
  assert.equal(session.isSettled(), false);
  assert.deepEqual(events, [`${first}:start`, `${first}:cancelled`, `${last}:start`]);
  at(30);
  session.response(last);
  session.frame(last);
  session.content(last);
  session.end(last);
  assert.equal(session.isSettled(), true);
  assert.deepEqual(lines, []);
});

test("a tap that opened nothing ends unmeasured and the screen under it is settled again", () => {
  const { session, events, lines } = setup();
  const page = session.routeCommitted("/library/artist/3")!;
  session.frame(page);
  session.content(page);
  session.end(page);
  let released = 0;
  session.onSettled(() => {
    if (session.isSettled()) released++;
  });
  const tap = session.begin("goToArtist", "Artist");
  assert.equal(session.isSettled(), false);
  session.dismiss(tap + 1);
  assert.equal(session.active()?.id, tap, "another id cannot end it");
  session.dismiss(tap);
  assert.equal(session.active(), null);
  assert.equal(session.isSettled(), true);
  assert.equal(released, 1);
  assert.deepEqual(events, [`${tap}:start`, `${tap}:cancelled`]);
  session.dismiss(tap);
  session.response(tap);
  assert.equal(released, 1);
  assert.deepEqual(lines, []);
});

test("slow tap and screen record different milestones and summary retains throttled samples", () => {
  const { session, at, wallAt, wall, lines } = setup();
  session.routeCommitted("/albums");
  const id = session.begin("push", "/artist/12");
  at(120);
  session.response(id);
  at(180);
  session.frame(id);
  at(1400);
  session.content(id);
  at(1500);
  session.end(id);
  session.leave();
  assert.equal(lines.length, 3);
  assert.match(lines[0]!, /response 120 ms, first frame 180 ms, settled 1.5 s/);
  assert.match(lines[1]!, /content 1.4 s/);
  assert.match(
    lines[2]!,
    /1 taps; push 1 first frame median 180 ms p90 180 ms, response median 120 ms p90 120 ms/,
  );
  at(2000);
  const second = session.begin("tab", "/songs");
  at(2020);
  session.response(second);
  session.frame(second);
  session.content(second);
  session.end(second);
  const base = wall();
  wallAt(base + 299999);
  session.leave();
  assert.equal(lines.length, 3);
  wallAt(base + 300000);
  session.leave();
  assert.equal(lines.length, 4);
  assert.match(
    lines[3]!,
    /tab 1 first frame median 20 ms p90 20 ms, response median 20 ms p90 20 ms/,
  );
  wallAt(base + 600000);
  session.leave();
  assert.equal(lines.length, 4);
});

test("cold-launch screens settle without a fake tap or summary", () => {
  const { session, at, lines } = setup();
  const id = session.routeCommitted("/")!;
  at(20);
  session.frame(id);
  session.end(id);
  at(401);
  session.content(id);
  assert.equal(session.isSettled(), true);
  session.leave();
  assert.deepEqual(lines, [
    "Slow screen /: first frame 20 ms, content 401 ms (budget 50 ms / 400 ms); reads: none",
  ]);
});

test("reads, JS blocks, missed frames and hitches join the opening and speed summary", () => {
  const { session, at, lines } = setup();
  const id = session.begin("push", "/artist/12");
  session.jsBlock(-30, 10); // Before the touch: not this transition's block.
  session.jsBlock(20, 380);
  session.read("artist", 45);
  session.hitch(800);
  session.onTransition((event) => {
    if (event.phase === "settled") session.frames(event.id, 3);
  });
  at(410);
  session.response(id);
  session.frame(id);
  session.content(id);
  session.end(id);
  session.leave();
  assert.match(lines[0]!, /longest JS block 380 ms$/);
  assert.match(lines[1]!, /reads: artist 45 ms$/);
  assert.match(lines[2]!, /missed frames 3/);
  assert.match(lines[2]!, /hitches 1 \(longest 800 ms\)/);
});

test("late UI frame totals reach the same screen summary", () => {
  const { session, at, lines } = setup();
  const id = session.begin("push", "/last");
  at(20);
  session.response(id);
  session.frame(id);
  session.content(id);
  session.end(id);
  session.frames(id, 4);
  session.leave();
  assert.match(lines[0]!, /missed frames 4/);
});

test("a settled listener can navigate without the old completion erasing the new transition", () => {
  const { session, at } = setup();
  const id = session.begin("push", "/first");
  let next = 0;
  session.onTransition((event) => {
    if (event.id === id && event.phase === "settled") next = session.begin("push", "/next");
  });
  at(20);
  session.response(id);
  session.frame(id);
  session.content(id);
  session.end(id);
  assert.equal(session.active()?.id, next);
  assert.equal(session.isSettled(), false);
});

test("an intermediate tab commit cannot become the last tap's destination or first frame", () => {
  const { session, at, lines } = setup();
  const id = session.begin("tab", "/(tabs)/songs");
  at(10);
  assert.equal(session.routeCommitted("/library"), null);
  assert.equal(session.active()?.to, "/(tabs)/songs");
  at(130);
  assert.equal(session.routeCommitted("/songs"), id);
  at(160);
  session.frame(id);
  session.content(id);
  session.end(id);
  assert.match(lines[0]!, /to \/songs from \/: response 130 ms, first frame 160 ms/);
});

test("a pushed screen committed on the way to a section tab is intermediate", () => {
  const { session, at, lines } = setup();
  const id = session.begin("tab", "/(tabs)/songs");
  at(10);
  assert.equal(session.routeCommitted("/library/album/12"), null);
  assert.equal(session.active()?.to, "/(tabs)/songs");
  at(130);
  assert.equal(session.routeCommitted("/songs"), id);
  at(160);
  session.frame(id);
  session.content(id);
  session.end(id);
  assert.match(lines[0]!, /to \/songs from \/: response 130 ms, first frame 160 ms/);
});

test("switching to Home or Search with a pushed screen still settles the tab timing", () => {
  for (const target of ["/", "/(tabs)/search"]) {
    const { session, at, lines } = setup();
    const id = session.begin("tab", target);
    at(120);
    assert.equal(session.routeCommitted("/library/album/12"), id);
    at(180);
    session.frame(id);
    session.content(id);
    session.end(id);
    assert.equal(session.isSettled(), true);
    assert.match(lines[0]!, /to \/library\/album\/12.*settled 180 ms/);
  }
});

test("rapidly superseded taps still count without inventing response timestamps", () => {
  const { session, at, lines } = setup();
  session.begin("push", "/first");
  at(10);
  const last = session.begin("tab", "/last");
  at(30);
  session.response(last);
  session.frame(last);
  session.content(last);
  session.end(last);
  session.leave();
  assert.match(lines[0]!, /2 taps/);
  assert.match(lines[0]!, /push 1 response not observed/);
  assert.match(
    lines[0]!,
    /tab 1 first frame median 20 ms p90 20 ms, response median 20 ms p90 20 ms/,
  );
});

test("a measured response survives cancellation even when the screen never finished", () => {
  const { session, at, lines } = setup();
  const first = session.begin("push", "/first");
  at(101);
  session.response(first);
  at(110);
  const last = session.begin("tab", "/last");
  at(130);
  session.response(last);
  session.frame(last);
  session.content(last);
  session.end(last);
  session.leave();
  assert.match(lines[0]!, /push 1 response median 101 ms p90 101 ms/);
  assert.match(lines[0]!, /slow 1/);
});

test("perf stamps take the workload when JS starts the interaction, excluding later work", () => {
  let background = ["scan", "2 downloads", "private"];
  const { session, attempts } = setup(() => ({
    background,
    offline: false,
    playing: background.length > 0,
  }));
  session.begin("push", "/private");
  background = [];
  session.backgroundChanged();
  session.begin("push", "/second");
  background = ["scan"];
  session.backgroundChanged();
  session.begin("push", "/third");
  assert.deepEqual(
    attempts.map((stamp) => stamp.load),
    [
      { playing: true, scan: true, downloads: 2 },
      { playing: false, scan: false, downloads: 0 },
    ],
  );
  assert.doesNotMatch(JSON.stringify(attempts), /private/);
});

test("work that started and ended within the tap window and offline state are retained", () => {
  let background = ["scan"];
  let offline = false;
  const { session, at, lines } = setup(() => ({ background, offline }));
  const id = session.begin("push", "/artist/12");
  background = ["import", "3 downloads", "Magic Queue batch"];
  offline = true;
  session.backgroundChanged();
  background = [];
  offline = false;
  at(1200);
  session.response(id);
  session.frame(id);
  session.content(id);
  session.end(id);
  assert.match(
    lines[0]!,
    /meanwhile: scan, import, 3 downloads, Magic Queue batch; offline; longest JS block 0 ms$/,
  );
});

test("the real slow-read boundary contributes its operation to the opening screen", async (t) => {
  const { connectLibraryReadLog, onSlowLibraryRead, timeLibraryRead } =
    await import("../log/slowLibraryReads.ts");
  let now = 0;
  t.mock.method(performance, "now", () => now);
  const lines: string[] = [];
  const session = createTimingSession({
    now: () => now,
    wallNow: () => 0,
    write: (line) => lines.push(line),
    context: () => ({ background: [], offline: false }),
    build: () => ({ version: "test", commit: "abc1234" }),
    later: (_ms, run) => run(),
  });
  const flush = connectLibraryReadLog({ route: session.route, write: (line) => lines.push(line) });
  const stop = onSlowLibraryRead((read) => session.read(read.operation, read.durationMs));
  t.after(() => {
    stop();
    flush();
  });
  const id = session.begin("push", "/artist/12");
  session.routeCommitted("/artist/12");
  session.frame(id);
  assert.deepEqual(
    timeLibraryRead("artist songs", () => {
      now = 450;
      return [1, 2];
    }),
    [1, 2],
  );
  session.content(id);
  session.end(id);
  assert.match(
    lines.find((line) => line.startsWith("Slow screen"))!,
    /reads: artist songs 450 ms$/,
  );
  flush();
  assert.match(lines.at(-1)!, /Read "artist songs" held JS 450 ms \(2 rows\) on \/artist\/12$/);
});

/** A pop drawn 20 ms after it began, as the phone's are (#866). */
const finishPop = (h: ReturnType<typeof setup>, id: number, began: number) => {
  h.at(began + 10);
  h.session.response(id);
  h.at(began + 20);
  h.session.frame(id);
  h.session.content(id);
  h.at(began + 450);
  h.session.end(id);
};

test("a Back press after a scroll counts from itself, not from the scroll (#866)", () => {
  const h = setup();
  h.at(100);
  h.session.touch(100);
  h.at(150);
  h.session.touchEnded(); // The list's native scroll takes the touch over, finger still down.
  h.at(2650);
  assert.equal(h.session.hasTouch(), false);
  const id = h.session.beginTouched("pop", "/playlists");
  finishPop(h, id, 2650);
  assert.deepEqual(h.lines, []);
});

test("a touch lasts 300 ms past its end, then whatever begins counts from now", () => {
  const h = setup();
  h.at(100);
  h.session.touch(100);
  h.at(200);
  h.session.touchEnded();
  h.at(499);
  assert.equal(h.session.hasTouch(), true);
  h.at(500);
  assert.equal(h.session.hasTouch(), false);
});

test("a press whose JS was blocked counts from its touch, however late JS heard the lift", () => {
  const h = setup();
  // Touch at 100, lift at 150; JS was blocked until 900, then hears both and the press together.
  h.at(900);
  h.session.touch(100);
  h.at(905);
  h.session.touchEnded();
  h.at(910);
  const id = h.session.beginTouched("pop", "/playlists");
  finishPop(h, id, 910);
  assert.match(h.lines[0]!, /^Slow pop to \/playlists from \/: response 820 ms/);
});

test("a touch delayed over a minute behind blocked JS still counts from its native timestamp", () => {
  const h = setup();
  h.at(70_000);
  h.session.touch(10);
  h.at(70_005);
  h.session.touchEnded();
  h.at(70_010);
  const id = h.session.beginTouched("pop", "/playlists");
  finishPop(h, id, 70_010);
  assert.match(h.lines[0]!, /response 70\.0 s, first frame 70\.0 s/);
});

test("a press handled before the root hears the lift leaves no touch behind", () => {
  const h = setup();
  h.at(100);
  h.session.touch(100);
  h.at(110);
  h.session.beginTouched("pop", "/playlists");
  h.session.touchEnded();
  assert.equal(h.session.hasTouch(), false);
});

test("a new touch doesn't inherit the end of the one before it", () => {
  const h = setup();
  h.at(100);
  h.session.touch(100);
  h.session.touchEnded();
  h.at(1000);
  h.session.touch(1000);
  h.at(2000);
  assert.equal(h.session.hasTouch(), true);
});

test("leaving the app forgets a touch whose end may never come", () => {
  const h = setup();
  h.at(100);
  h.session.touch(100);
  h.session.forgetTouch();
  assert.equal(h.session.hasTouch(), false);
});

test("an on-screen press counts from its touch, which it uses up", () => {
  const h = setup();
  h.at(100);
  h.session.touch(90);
  assert.equal(h.session.hasTouch(), true);
  h.at(3000);
  const id = h.session.beginTouched("pop", "/playlists");
  assert.equal(h.session.hasTouch(), false);
  finishPop(h, id, 3000);
  assert.match(h.lines[0]!, /^Slow pop to \/playlists from \/: response 2\.9 s/);
  h.lines.length = 0;
  const next = h.session.beginTouched("pop", "/");
  finishPop(h, next, 3450);
  assert.deepEqual(h.lines, []);
});

test("a future timestamp from another clock counts from the JS event", () => {
  const h = setup();
  h.at(100_000);
  h.session.touch(1_700_000_000_000);
  const id = h.session.beginTouched("pop", "/playlists");
  finishPop(h, id, 100_000);
  assert.deepEqual(h.lines, []);
});

test("a touch JS heard over a minute ago, still held, makes nothing that begins now", () => {
  const h = setup();
  h.at(100);
  h.session.touch(100);
  h.at(60_099);
  assert.equal(h.session.hasTouch(), true);
  h.at(60_100);
  assert.equal(h.session.hasTouch(), false);
  const id = h.session.beginTouched("pop", "/playlists");
  finishPop(h, id, 60_100);
  assert.deepEqual(h.lines, []);
});

test("a slow tap's line names a JS block reported after the tap settled (#1446)", () => {
  const { session, at, lines, waited } = setup(undefined, { deferred: true });
  const id = session.begin("tab", "/");
  at(363);
  session.response(id);
  session.frame(id);
  session.content(id);
  session.end(id);
  const taps = () => lines.filter((line) => line.startsWith("Slow tab"));
  assert.deepEqual(taps(), []);
  // The render the tap settled in is reported as a long task only once it ended.
  session.jsBlock(150, 237);
  waited();
  assert.equal(taps().length, 1);
  assert.match(taps()[0]!, /^Slow tab to \/ .*longest JS block 237 ms$/);
});

test("a Back press counts from itself when JS never heard the last touch end (#1488)", () => {
  const h = setup();
  // A long press on a slot starts edit mode, which swaps the slot's view under the finger:
  // Android drops the touch's end, so JS still holds the touch when Back comes 5.6 s later.
  h.at(100);
  h.session.touch(100);
  h.at(5700);
  h.session.backPressed();
  assert.equal(h.session.hasTouch(), false);
  const id = h.session.beginTouched("nowPlayingClose", "Now Playing closed");
  finishPop(h, id, 5700);
  assert.deepEqual(h.lines, [
    "Back pressed 5.6 s after a touch whose end Wave never heard: Back counts from itself",
  ]);
});

test("a Back gesture still counts from its touch, which the system took over (#866)", () => {
  const h = setup();
  h.at(100);
  h.session.touch(100);
  h.at(150);
  h.session.touchEnded(); // The system's back gesture takes the touch over.
  h.at(300);
  h.session.backPressed();
  const id = h.session.beginTouched("pop", "/playlists");
  finishPop(h, id, 300);
  assert.match(h.lines[0]!, /^Slow pop to \/playlists from \/: response 210 ms/);
});

test("a long-press menu counts from the finger, logs the time after its delay with the blocks and UI frames meanwhile (#1555)", () => {
  const { session, at, lines, events, waited } = setup(undefined, { deferred: true });
  session.routeCommitted("/library/songs");
  at(1_000);
  // The hold delay elapsed at 1 500; JS heard it late, at 1 540.
  at(1_540);
  const id = session.beginLongPressMenu(1_000, 500)!;
  assert.deepEqual(events.at(-1), `${id}:start`);
  assert.equal(session.isSettled(), false);
  session.jsBlock(1_420, 100);
  at(1_590);
  session.response(id);
  at(1_610);
  session.frame(id);
  session.content(id);
  at(1_750);
  session.end(id);
  assert.equal(session.isSettled(), true);
  assert.deepEqual(events.at(-1), `${id}:settled`);
  // The line waits for the window's late blocks and the entrance's UI frames.
  assert.deepEqual(lines, []);
  session.jsBlock(1_700, 60);
  session.uiFrames(id, { count: 3, longestGapMs: 50 });
  waited();
  assert.deepEqual(lines, [
    "Slow long-press menu on /library/songs: delay 500 ms, then first frame 110 ms after it (budget 100 ms); meanwhile: none; longest JS block 100 ms; UI frames missed 3 (longest gap 50 ms)",
  ]);
  session.leave();
  assert.match(lines.at(-1)!, /long-press menu after its delay 1 first frame median 110 ms/);
});

test("a menu prepared during the hold logs when the UI thread showed its veil (#1611)", () => {
  const { session, at, lines, waited } = setup(undefined, { deferred: true });
  session.routeCommitted("/library/songs");
  at(1_130);
  // The veil showed at 1 118, 8 ms after the 110 ms delay; JS heard the delay at 1 130.
  const id = session.beginLongPressMenu(1_000, 110)!;
  session.veil(id, 1_118);
  session.veil(id, 1_140);
  session.response(id);
  at(1_150);
  session.frame(id);
  session.content(id);
  at(1_300);
  session.end(id);
  session.uiFrames(id, { count: 0, longestGapMs: 16 });
  waited();
  assert.match(
    lines[0]!,
    /first frame 40 ms after it \(budget 100 ms\); veil 8 ms after the delay;/,
  );
});

test("a long press that opens no menu, or is called off, logs nothing (#1555)", () => {
  const { session, at, lines, waited } = setup(undefined, { deferred: true });
  const none = session.beginLongPressMenu(0, 500)!;
  at(520);
  session.dismiss(none);
  assert.equal(session.isSettled(), true);
  const calledOff = session.beginLongPressMenu(1_000, 500)!;
  at(1_510);
  session.response(calledOff);
  session.dismiss(calledOff);
  session.frame(calledOff);
  session.content(calledOff);
  session.end(calledOff);
  session.uiFrames(calledOff, { count: 1, longestGapMs: 40 });
  waited();
  session.leave();
  assert.deepEqual(lines, []);
});

test("a long press during a still-settling tap is timed beside it, and that tap keeps its lines (#1641)", () => {
  const { session, at, lines, events } = setup();
  session.routeCommitted("/albums");
  const push = session.begin("push", "/artist/12");
  at(120);
  session.response(push);
  at(180);
  session.frame(push);
  // The artist's rows are on screen, its content still loading: a long press on one of them.
  at(700);
  const menu = session.beginLongPressMenu(200, 500)!;
  assert.notEqual(menu, null);
  // The push stays the step under way: its frame counters and its settling go on.
  assert.deepEqual(events, [`${push}:start`]);
  assert.equal(session.active()!.id, push);
  assert.equal(session.isSettled(), false);
  session.jsBlock(705, 260);
  at(980);
  session.response(menu);
  session.frame(menu);
  session.content(menu);
  at(1_200);
  session.end(menu);
  // The menu settling settles nothing else: the push still loads.
  assert.equal(session.isSettled(), false);
  assert.equal(session.active()!.id, push);
  assert.match(
    lines[0]!,
    /^Slow long-press menu on \/albums: delay 500 ms, then first frame 280 ms after it/,
  );
  assert.match(lines[0]!, /during push to \/artist\/12/);
  assert.match(lines[0]!, /longest JS block 260 ms; UI frames not measured/);
  at(1400);
  session.content(push);
  at(1500);
  session.end(push);
  assert.equal(session.isSettled(), true);
  assert.deepEqual(events, [`${push}:start`, `${push}:settled`]);
  session.leave();
  assert.match(
    lines[1]!,
    /^Slow push to \/artist\/12 from \/albums: response 120 ms, first frame 180 ms/,
  );
  assert.match(lines[2]!, /content 1.4 s/);
  assert.match(lines[3]!, /2 taps; push 1 first frame median 180 ms/);
  assert.match(lines[3]!, /long-press menu after its delay 1 first frame median 280 ms/);
});

test("a menu timed beside a settling tap ends unmeasured when called off, and a newer press replaces it (#1641)", () => {
  const { session, at, lines, events } = setup();
  session.routeCommitted("/albums");
  const push = session.begin("push", "/artist/12");
  at(700);
  const first = session.beginLongPressMenu(200, 500)!;
  session.dismiss(first);
  assert.equal(session.active()!.id, push);
  at(1_400);
  const second = session.beginLongPressMenu(900, 500)!;
  const third = session.beginLongPressMenu(1_000, 300)!;
  at(1_500);
  // The replaced menu's late callbacks match nothing.
  session.response(second);
  session.frame(second);
  session.content(second);
  session.end(second);
  assert.deepEqual(lines, []);
  session.response(third);
  session.frame(third);
  session.content(third);
  session.end(third);
  assert.equal(lines.length, 1);
  assert.match(lines[0]!, /first frame 200 ms after it/);
  assert.deepEqual(events, [`${push}:start`]);
  assert.equal(session.active()!.id, push);
});

test("a long press supersedes an untapped step, or an older menu still opening (#1555)", () => {
  const { session, at, events } = setup();
  session.routeCommitted("/");
  const cold = session.active()!.id;
  at(500);
  const first = session.beginLongPressMenu(0, 400);
  assert.notEqual(first, null);
  at(2_000);
  const second = session.beginLongPressMenu(1_500, 400);
  assert.notEqual(second, null);
  assert.deepEqual(events, [`${first}:start`, `${first}:cancelled`, `${second}:start`]);
  assert.notEqual(cold, first);
});

test("a menu's line still waiting is written when Wave leaves the screen, its UI frames unmeasured", () => {
  const { session, at, lines } = setup(undefined, { deferred: true });
  session.routeCommitted("/");
  const id = session.beginLongPressMenu(0, 400)!;
  at(430);
  session.response(id);
  session.frame(id);
  session.content(id);
  session.end(id);
  session.leave();
  assert.equal(
    lines[0],
    "Long-press menu on /: delay 400 ms, then first frame 30 ms after it (budget 100 ms); meanwhile: none; longest JS block 0 ms; UI frames not measured",
  );
});

test("a tap's first frame is the one Android drew on screen, JS's frame second (#1569)", () => {
  const { session, at, lines, events, waited } = setup(undefined, { deferred: true });
  session.routeCommitted("/library");
  at(1_000);
  const id = session.begin("tab", "/");
  at(1_150);
  session.routeCommitted("/");
  session.drawing(id);
  at(1_377);
  session.frame(id);
  session.content(id);
  session.end(id);
  // Settling doesn't wait for the frame on screen: the next tap can begin meanwhile.
  assert.equal(session.isSettled(), true);
  assert.deepEqual(events.at(-1), `${id}:settled`);
  at(1_700);
  session.drawn(id, 1_627);
  waited();
  waited();
  assert.match(lines[0]!, /^Slow screen \/: first frame 627 ms on screen \(JS 377 ms\)/);
  assert.equal(lines.length, 2);
  assert.match(
    lines[1]!,
    /^Slow tab to \/ from \/library: response 150 ms, first frame 627 ms on screen \(JS 377 ms\), settled 627 ms/,
  );
  session.leave();
  assert.match(
    lines.at(-1)!,
    /tab 1 first frame median 627 ms p90 627 ms, JS first frame median 377 ms p90 377 ms/,
  );
});

test("a frame Android never reported leaves the JS frame, after a wait (#1569)", () => {
  const { session, at, lines, waited } = setup(undefined, { deferred: true });
  session.routeCommitted("/library");
  const id = session.begin("tab", "/");
  at(150);
  session.routeCommitted("/");
  session.drawing(id);
  at(377);
  session.frame(id);
  session.content(id);
  session.end(id);
  waited();
  waited();
  assert.match(
    lines.find((line) => line.startsWith("Slow tab"))!,
    /first frame 377 ms, settled/,
  );
  // A late answer changes nothing.
  session.drawn(id, 600);
  waited();
  assert.equal(lines.length, 2);
});

test("Wave leaving the screen writes a tap still waiting for its frame on screen (#1569)", () => {
  const { session, at, lines } = setup(undefined, { deferred: true });
  session.routeCommitted("/library");
  const id = session.begin("tab", "/");
  at(150);
  session.routeCommitted("/");
  session.drawing(id);
  at(377);
  session.frame(id);
  session.content(id);
  session.end(id);
  session.leave();
  assert.match(
    lines.find((line) => line.startsWith("Slow tab"))!,
    /first frame 377 ms, settled/,
  );
  assert.match(lines.at(-1)!, /tab 1 first frame median 377 ms/);
});

test("a slow tap names every render over 30 ms in its window, with its offset (#1569)", () => {
  const { session, at, lines } = setup();
  session.routeCommitted("/library");
  session.render("Before", 0, 200);
  at(1_000);
  const id = session.begin("tab", "/");
  session.render("index", 1_007, 210);
  session.render("HomeSections", 1_020, 180);
  session.render("Tiny", 1_030, 30);
  at(1_250);
  session.routeCommitted("/");
  session.frame(id);
  session.content(id);
  session.end(id);
  assert.match(
    lines.find((line) => line.startsWith("Slow tab"))!,
    /; renders over 30 ms: index 210 ms at \+7 ms, HomeSections 180 ms at \+20 ms$/,
  );
});

test("a long-press menu's first frame on screen counts after its delay (#1569)", () => {
  const { session, at, lines, waited } = setup(undefined, { deferred: true });
  session.routeCommitted("/library/songs");
  at(1_540);
  const id = session.beginLongPressMenu(1_000, 500)!;
  at(1_590);
  session.response(id);
  session.drawing(id);
  at(1_610);
  session.frame(id);
  session.content(id);
  at(1_750);
  session.end(id);
  session.drawn(id, 1_640);
  session.uiFrames(id, { count: 0, longestGapMs: 10 });
  waited();
  waited();
  assert.match(
    lines[0]!,
    /then first frame 140 ms after it on screen \(JS 110 ms\) \(budget 100 ms\)/,
  );
});

test("a JS block reported while a tap waits for its frame on screen still counts (#1569)", () => {
  const { session, at, lines, waited } = setup(undefined, { deferred: true });
  session.routeCommitted("/library");
  at(1_000);
  const id = session.begin("tab", "/");
  at(1_150);
  session.routeCommitted("/");
  session.drawing(id);
  at(1_377);
  session.frame(id);
  session.content(id);
  session.end(id);
  // A long task from 1,077 to 1,377, reported as JS frees up, before Android's frame arrives.
  at(1_500);
  session.jsBlock(1_077, 300);
  at(1_700);
  session.drawn(id, 1_627);
  waited();
  waited();
  assert.match(
    lines.find((line) => line.startsWith("Slow tab"))!,
    /longest JS block 300 ms/,
  );
});

test("a step's first frame counts from its own first commit, not one before it began (#1569)", () => {
  const { session, at } = setup();
  at(905);
  session.touch(900);
  // The last navigation's tail commit, after the touch but before the tap's step began.
  at(950);
  session.committing();
  at(1_000);
  const id = session.beginTouched("tab", "/");
  at(1_100);
  session.committing();
  at(1_150);
  session.committing();
  assert.deepEqual(session.firstFrameFrom(id), { atMs: 1_100 });
});

test("an unstamped step's first frame counts from a mount since its step began (#1569)", () => {
  const { session, at } = setup();
  at(905);
  session.touch(900);
  at(1_000);
  const id = session.beginTouched("queue", "Queue");
  // A surface's layout effect asks after its commit: native looks back to when the step began,
  // not to the touch, whose press feedback committed too.
  at(1_140);
  assert.deepEqual(session.firstFrameFrom(id), { atMs: 1_140, sinceMs: 1_000 });
  const next = session.begin("tab", "/library");
  at(1_200);
  // A stale step's question counts from now.
  assert.deepEqual(session.firstFrameFrom(id), { atMs: 1_200 });
  assert.deepEqual(session.firstFrameFrom(next), { atMs: 1_200, sinceMs: 1_140 });
});

/** A push from a tap: touch at 1000, lift at 1096 (heard at 1100), press at 1137. */
const liftedPush = (h: ReturnType<typeof setup>, liftHeardFirst = true) => {
  h.at(1_000);
  h.session.touch(1_000);
  if (liftHeardFirst) {
    h.at(1_100);
    h.session.touchEnded(1_096);
  }
  h.at(1_137);
  const id = h.session.beginTouched("push", "/settings");
  if (!liftHeardFirst) h.session.touchEnded(1_096);
  h.at(1_149);
  h.session.dispatched();
  h.at(1_300);
  h.session.routeCommitted("/settings");
  h.session.render("settings", 1_293, 146);
  h.at(1_400);
  h.session.frame(id);
  h.session.content(id);
  h.at(1_500);
  h.session.end(id);
  return id;
};

test("a push's line splits the hold, JS's wait and the dispatch, and counts from the lift (#1600)", () => {
  for (const liftHeardFirst of [true, false]) {
    const h = setup();
    liftedPush(h, liftHeardFirst);
    assert.equal(
      h.lines[0],
      "Slow push to /settings from /: held 96 ms, JS waited 41 ms, dispatch +53 ms, response 204 ms, first frame 304 ms, settled 404 ms (budget 100 ms response / 50 ms first frame, from the lift); meanwhile: none; longest JS block 0 ms; renders over 30 ms: settings 146 ms at +197 ms",
      `lift heard ${liftHeardFirst ? "before" : "after"} the press`,
    );
  }
});

test("budgets count from the lift: a long hold with a quick response is on time (#1600)", () => {
  const h = setup();
  h.at(0);
  h.session.touch(0);
  h.at(400);
  h.session.touchEnded(400);
  const id = h.session.beginTouched("pop", "/playlists");
  h.at(440);
  h.session.routeCommitted("/playlists");
  h.session.frame(id);
  h.session.content(id);
  h.session.end(id);
  assert.deepEqual(h.lines, []);
  h.session.leave();
  assert.match(h.lines[0]!, /pop 1 first frame median 40 ms p90 40 ms, response median 40 ms/);
});

test("only the step's first dispatch counts, and none without a step under way (#1600)", () => {
  const h = setup();
  h.at(10);
  h.session.dispatched();
  h.at(20);
  const id = h.session.begin("pop", "Back");
  h.at(25);
  h.session.dispatched();
  h.at(90);
  h.session.dispatched();
  h.at(200);
  h.session.routeCommitted("/");
  h.session.frame(id);
  h.session.content(id);
  h.session.end(id);
  assert.match(
    h.lines[0]!,
    /^Slow pop to \/ from \/: dispatch \+5 ms, response 180 ms, .*from the press\)/,
  );
});

test("a touch a scroll took over has no lift: its step counts from the touch (#1600)", () => {
  const h = setup();
  h.at(100);
  h.session.touch(100);
  h.at(150);
  h.session.touchEnded();
  h.at(160);
  const id = h.session.beginTouched("pop", "/playlists");
  h.session.touchEnded(155);
  finishPop(h, id, 160);
  assert.match(h.lines[0]!, /from \/: response 70 ms, .*from the touch\)/);
});

test("a swipe still counts from its touch, and its line adds the finger's lift (#3449)", () => {
  const h = setup();
  h.at(100);
  h.session.touch(100);
  h.at(150);
  h.session.touchEnded();
  h.at(160);
  const id = h.session.beginTouched("pop", "/playlists");
  h.session.fingerLifted(id, 158);
  h.session.fingerLifted(id + 1, 159);
  finishPop(h, id, 400);
  const [line] = h.lines;
  const [, response] = /response (\d+) ms, .*from the touch\)/.exec(line!)!;
  assert.match(
    line!,
    new RegExp(
      `from the finger's lift at \\+58 ms: response ${Number(response) - 58} ms, first frame \\d+ ms$`,
    ),
  );
});

test("a later touch's lift isn't the step's (#1600)", () => {
  const h = setup();
  h.at(100);
  h.session.touch(100);
  h.at(110);
  const id = h.session.beginTouched("pop", "/playlists");
  h.at(120);
  h.session.touch(120);
  h.session.touchEnded(130);
  finishPop(h, id, 400);
  assert.doesNotMatch(h.lines[0]!, /held/);
});

test("a switch the UI thread makes counts its first frame from its own stamp (#1600)", () => {
  const h = setup();
  h.at(1_000);
  const id = h.session.begin("tab", "/library");
  h.at(1_010);
  h.session.uiStarted(id, 1_004);
  h.session.committing();
  assert.deepEqual(h.session.firstFrameFrom(id), { atMs: 1_004, ui: true });
  h.session.uiStarted(id, 1_030);
  assert.deepEqual(h.session.firstFrameFrom(id), { atMs: 1_004, ui: true });
  h.session.uiStarted(id + 1, 1_040);
});

test("perf ledger keeps superseded and dismissed gestures and excludes routes from marks", () => {
  const { session, attempts, at } = setup();
  const first = session.begin("tab", "/private");
  at(11);
  const menu = session.beginLongPressMenu(2, 8);
  session.dismiss(menu);
  at(20);
  const last = session.begin("push", "/private");
  session.response(last);
  at(30);
  session.frame(last);
  at(45);
  session.content(last);
  session.end(last);
  assert.deepEqual(
    attempts.map((a) => [a.id, a.outcome, a.inputMs]),
    [
      [menu, "dismissed", 10],
      [first, "superseded", 0],
      [last, "settled", 20],
    ],
  );
  assert.doesNotMatch(JSON.stringify(attempts), /private/);
  assert.equal(attempts[2]?.contentMs, 45);
});

test("a window with only counted interactions writes its summary, and starts the next empty", () => {
  const { session, interactions, lines, wall, wallAt } = setup(undefined, { counting: true });
  interactions.showing("/albums");
  session.touch(0);
  session.touch(0, false);
  interactions.claim("scroll");
  session.touchEnded();
  session.forgetTouch();
  session.leave();
  assert.equal(
    lines.at(-1)?.replace(/^.*?\): /, ""),
    "0 taps; slow 0, lost 0, hitches 0 (longest 0 ms); timed 0 of 1 interactions; counted only 1: scroll on /albums 1",
  );
  wallAt(wall() + 300_000);
  session.leave();
  assert.equal(lines.length, 1);
});

test("a tap, Back's gesture and a drag that opened something count as timed alone", () => {
  const { session, lines, at } = setup(undefined, { counting: true });
  session.touch(0);
  session.touchEnded(0);
  session.beginTouched("push", "/artist/12");
  // A long drag: its step begins well after the touch was taken over.
  at(1000);
  session.touch(1000);
  session.touchEnded();
  at(2000);
  session.beginTouched("nowPlayingClose", "Now Playing");
  at(3000);
  session.touch(3000);
  session.touchEnded();
  at(3200);
  session.backPressed();
  session.beginTouched("pop", "Back");
  session.forgetTouch();
  session.leave();
  assert.match(
    lines.at(-1)!,
    /; timed 3 of 3 interactions: push on \/ 1, Now Playing close on \/ 1, pop on \/ 1$/,
  );
});

test("a hold that opened no menu leaves its touch to be counted", () => {
  const { session, lines } = setup(undefined, { counting: true });
  session.touch(0);
  session.dismiss(session.beginLongPressMenu(0, 300));
  session.forgetTouch();
  session.leave();
  assert.match(lines.at(-1)!, /; counted only 1: unknown on \/ 1$/);
});

test("Back long after a drag counts from itself, and the drag counts too", () => {
  const { session, lines, at } = setup(undefined, { counting: true });
  session.touch(0);
  session.touchEnded();
  at(300);
  session.backPressed();
  session.beginTouched("pop", "Back");
  session.forgetTouch();
  session.leave();
  assert.match(lines.at(-1)!, /; timed 1 of 2 interactions: pop on \/ 1; counted only 1: drag on /);
});

test("a touch lifted far from where it began is a drag, and a summary leaves an open one out", () => {
  const { session, interactions, lines, wall, wallAt } = setup(undefined, { counting: true });
  session.touch(0, true, 10, 10);
  session.touchEnded(0, 10, 40);
  // Wave came back, and was touched, before the last visit's summary was written.
  session.touch(0, true, 10, 10);
  session.leave();
  assert.match(lines.at(-1)!, /; counted only 1: drag on \/ 1$/);
  interactions.claim("songTap");
  session.forgetTouch();
  wallAt(wall() + 300_000);
  session.leave();
  assert.match(lines.at(-1)!, /; counted only 1: song tap on \/ 1$/);
});

test("a slow tap's one line also tells its slow screen and its late frames (#3390)", () => {
  const { session, lines, at, waited, wallAt, wall } = setup(undefined, {
    deferred: true,
    folds: true,
  });
  const events: TimingTransition[] = [];
  session.onTransition((event) => events.push(event));
  const open = (to: string, frameAt: number, contentAt: number) => {
    at(0);
    const id = session.begin("push", to);
    at(frameAt);
    session.response(id);
    session.frame(id);
    session.read("Songs", 210);
    at(contentAt);
    session.content(id);
    session.end(id);
    return events.at(-1)!;
  };
  const late = { JS: { count: 4, longestGapMs: 180 } };
  session.lateFrames(open("/songs", 200, 900), late);
  waited();
  assert.equal(lines.length, 1);
  assert.match(
    lines[0]!,
    /^Slow push to \/songs .*; content 900 ms; reads: Songs 210 ms; missed 4 frames \(longest gap 180 ms; JS\)$/,
  );
  // A quick tap's screen and stutter keep lines of their own; a shorter gap is only counted.
  session.lateFrames(open("/albums", 20, 900), late);
  session.lateFrames(open("/artists", 20, 30), { JS: { count: 1, longestGapMs: 40 } });
  waited();
  assert.deepEqual(
    lines.slice(1).map((line) => line.split(":")[0]!.slice(0, 40)),
    ["Slow screen /albums", "Push to /albums missed 4 frames (longest"],
  );
  wallAt(wall() + 1000);
  session.leave();
  assert.match(lines.at(-2)!, /^Speed since .*screen \/artists .*missed frames 1/);
  assert.equal(lines.at(-1), "Counted since then");
});
