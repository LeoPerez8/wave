import assert from "node:assert/strict";
import { test } from "node:test";

import { LEAVING_SCREEN_MAX_MS, createLeavingScreen, type TimingKind } from "./index.ts";

const setup = (front: string | null = "home") => {
  const timers: { ms: number; run: () => void; cancelled: boolean }[] = [];
  let screen = front;
  let soon: (() => void)[] = [];
  const leaving = createLeavingScreen({
    frontScreen: () => screen,
    soon: (run) => {
      soon.push(run);
    },
    later: (ms, run) => {
      const timer = { ms, run, cancelled: false };
      timers.push(timer);
      return () => {
        timer.cancelled = true;
      };
    },
  });
  const heard: (string | null)[] = [];
  leaving.subscribe((key) => heard.push(key));
  return {
    leaving,
    heard,
    timers,
    moveTo: (key: string | null) => {
      screen = key;
    },
    /** Runs what `soon` queued: the microtasks after the step's end. */
    flush: () => {
      const queued = soon;
      soon = [];
      for (const run of queued) run();
    },
  };
};

test("a push marks the screen in front as leaving until it settles", () => {
  const { leaving, heard, moveTo, flush } = setup();
  leaving.started(1, "push");
  assert.equal(leaving.leaving("home"), true);
  assert.equal(leaving.leaving("settings"), false);
  // The pushed screen is in front now: it isn't the one being left.
  moveTo("settings");
  assert.equal(leaving.leaving("settings"), false);
  leaving.ended(1);
  flush();
  assert.equal(leaving.leaving("home"), false);
  assert.deepEqual(heard, ["home", null]);
});

test("every navigation away from a screen pauses it: tabs, pops and links", () => {
  for (const kind of ["tab", "pop", "artistLink", "albumLink", "goToArtist"] as TimingKind[]) {
    const { leaving } = setup();
    leaving.started(1, kind);
    assert.equal(leaving.leaving("home"), true, kind);
  }
});

test("what opens over the screen doesn't pause it", () => {
  const kinds: TimingKind[] = [
    "nowPlayingOpen",
    "nowPlayingClose",
    "queue",
    "relatedOpen",
    "relatedClose",
    "choiceCard",
    "longPressMenu",
  ];
  for (const kind of kinds) {
    const { leaving, heard } = setup();
    leaving.started(1, kind);
    assert.equal(leaving.leaving("home"), false, kind);
    assert.deepEqual(heard, [], kind);
  }
});

test("a navigation called off or failed ends the pause", () => {
  const { leaving, heard, flush } = setup();
  leaving.started(1, "push");
  // `ended` is how the step ends, settled, cancelled or dismissed alike.
  leaving.ended(1);
  // The screen catches up just after, not inside the step's end.
  assert.equal(leaving.leaving("home"), true);
  flush();
  assert.equal(leaving.leaving("home"), false);
  assert.deepEqual(heard, ["home", null]);
});

test("a navigation that never ends stops pausing the screen after a while", () => {
  const { leaving, heard, timers, flush } = setup();
  leaving.started(1, "push");
  assert.equal(timers.length, 1);
  assert.equal(timers[0]!.ms, LEAVING_SCREEN_MAX_MS);
  timers[0]!.run();
  assert.equal(leaving.leaving("home"), false);
  assert.deepEqual(heard, ["home", null]);
  // Its late end changes nothing.
  leaving.ended(1);
  flush();
  assert.deepEqual(heard, ["home", null]);
});

test("ending stops the timer, and an older step's end or timer can't end a newer pause", () => {
  const { leaving, heard, timers, moveTo, flush } = setup();
  leaving.started(1, "push");
  leaving.ended(1);
  flush();
  assert.equal(timers[0]!.cancelled, true);
  moveTo("library");
  leaving.started(2, "tab");
  leaving.ended(1);
  flush();
  timers[0]!.run();
  assert.equal(leaving.leaving("library"), true);
  assert.deepEqual(heard, ["home", null, "library"]);
});

test("a newer navigation from the same screen keeps it paused without a gap", () => {
  const { leaving, heard, flush } = setup();
  leaving.started(1, "tab");
  // The next tap supersedes the first before the screen changed: the session ends the first
  // step, then begins the next, in the same turn.
  leaving.ended(1);
  leaving.started(2, "tab");
  flush();
  assert.equal(leaving.leaving("home"), true);
  assert.deepEqual(heard, ["home"]);
  leaving.ended(2);
  flush();
  assert.deepEqual(heard, ["home", null]);
});

test("a newer navigation from another screen moves the pause", () => {
  const { leaving, heard, moveTo, flush } = setup();
  leaving.started(1, "push");
  moveTo("settings");
  leaving.ended(1);
  leaving.started(2, "pop");
  flush();
  assert.equal(leaving.leaving("home"), false);
  assert.equal(leaving.leaving("settings"), true);
  assert.deepEqual(heard, ["home", "settings"]);
});

test("with no screen in front nothing pauses", () => {
  const { leaving, heard, timers } = setup(null);
  leaving.started(1, "push");
  assert.equal(leaving.leaving("home"), false);
  assert.deepEqual(heard, []);
  assert.equal(timers.length, 0);
});

test("a listener that stops hears nothing more", () => {
  const { leaving, flush } = setup();
  const heard: (string | null)[] = [];
  const stop = leaving.subscribe((key) => heard.push(key));
  leaving.started(1, "push");
  stop();
  leaving.ended(1);
  flush();
  assert.deepEqual(heard, ["home"]);
});

test("a step that isn't a navigation, begun just after, lets the screen catch up", () => {
  const { leaving, heard, flush } = setup();
  leaving.started(1, "push");
  leaving.ended(1);
  leaving.started(2, "longPressMenu");
  flush();
  assert.equal(leaving.leaving("home"), false);
  assert.deepEqual(heard, ["home", null]);
});
