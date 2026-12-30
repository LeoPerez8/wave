import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  EMPTY_PLAY_TRACKER,
  EMPTY_QUEUE,
  fadingPlaySoFar,
  isCountedPlay,
  keptPlayingEntry,
  movedToFollowing,
  playEndPending,
  playSoFar,
  reduceQueue,
  queueSourceAfter,
  RECAP_PLAY_CONTEXT,
  pickUpPlay,
  trackPlays,
  type PlayEvent,
  type PlayStep,
  type PlayerListening,
  type PlaybackSignal,
  type PlayTrackerState,
  type QueueCommand,
  type QueueState,
} from "./index.ts";

const MIN = 60_000;
const album = { kind: "album", id: "7" } as const;

type StateSignal = Extract<PlaybackSignal, { type: "state" }>;

/** What the player reports: entry `key` (playing track `trackId`, from the album). */
const playing = (
  at: number,
  key: string,
  trackId: string,
  options: {
    durationMs?: number | null;
    context?: PlayEvent["context"];
    source?: PlayEvent["source"];
  } = {},
): StateSignal => ({
  type: "state",
  at,
  key,
  status: "ready",
  playing: true,
  durationMs: options.durationMs === undefined ? 3 * MIN : options.durationMs,
  track: {
    trackId,
    context: options.context === undefined ? album : options.context,
    source: options.source ?? "phone",
  },
});

const paused = (at: number, key: string, trackId: string): StateSignal => ({
  ...playing(at, key, trackId),
  playing: false,
});

const moved = (
  at: number,
  key: string | null,
  reason: Extract<PlaybackSignal, { type: "transition" }>["reason"],
  toFollowing = false,
): PlaybackSignal => ({ type: "transition", at, key, reason, toFollowing });

/** The player jumped from `fromMs` to `toMs` within entry `key`. */
const seeked = (at: number, key: string, fromMs: number, toMs: number): PlaybackSignal => ({
  type: "seek",
  at,
  key,
  fromMs,
  toMs,
});

/** Feeds the signals in order; returns the plays that started and ended, and the final state. */
const run = (
  signals: readonly PlaybackSignal[],
  from: PlayTrackerState = EMPTY_PLAY_TRACKER,
): { state: PlayTrackerState; started: PlayEvent[]; ended: PlayEvent[] } => {
  let state = from;
  const started: PlayEvent[] = [];
  const ended: PlayEvent[] = [];
  for (const signal of signals) {
    const result = trackPlays(state, signal);
    state = result.state;
    for (const step of result.steps) {
      if (step.type === "started") started.push(step.play);
      else if (step.type === "ended") ended.push(step.play);
    }
  }
  return { state, started, ended };
};

describe("trackPlays", () => {
  test("editing the queue while the same entry plays counts one listen", () => {
    const { started, ended } = run([
      playing(0, "1", "a"),
      moved(90_000, "1", "sync"),
      playing(90_000, "1", "a"),
      moved(110_000, "1", "playlist"),
      playing(110_000, "1", "a"),
      moved(3 * MIN, "2", "auto"),
    ]);
    assert.equal(started.length, 1);
    assert.deepEqual(
      ended.map((play) => [play.endReason, play.listenedMs]),
      [["completed", 3 * MIN]],
    );
  });

  test("a streamed Recap song does not start a play event", () => {
    const { started, ended } = run([
      playing(0, "yt:v1", "yt:v1", { context: RECAP_PLAY_CONTEXT }),
      moved(MIN, "2", "sync"),
      playing(MIN, "2", "b"),
      moved(4 * MIN, "3", "seek"),
    ]);
    assert.deepEqual(
      started.map((play) => play.trackId),
      ["b"],
    );
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.listenedMs]),
      [["b", 3 * MIN]],
    );
  });

  test("an offline wait keeps one counted play and excludes time waiting for connection", () => {
    const { started, ended } = run([
      playing(1_000, "a", "yt:video"),
      { ...paused(21_000, "a", "yt:video"), status: "idle", networkInterrupted: true },
      { ...paused(81_000, "a", "yt:video"), status: "buffering" },
      playing(82_000, "a", "yt:video"),
      { ...paused(102_000, "a", "yt:video"), status: "ended" },
    ]);
    assert.equal(started.length, 1);
    assert.equal(ended.length, 1);
    assert.equal(ended[0]!.listenedMs, 40_000);
    assert.equal(isCountedPlay(ended[0]!), true);
  });
  test("stopping after a network interruption ends the play once without adding waiting time", () => {
    const { started, ended } = run([
      playing(1_000, "a", "yt:video"),
      { ...paused(21_000, "a", "yt:video"), status: "idle", networkInterrupted: true },
      { ...paused(621_000, "a", "yt:video"), status: "idle", networkInterrupted: false },
    ]);
    assert.equal(started.length, 1);
    assert.equal(ended.length, 1);
    assert.equal(ended[0]!.listenedMs, 20_000);
  });
  test("Next on a song the network cut ends its play as interrupted, not as a skip by Next", () => {
    const { state } = run([
      playing(1_000, "a", "yt:video"),
      { ...paused(11_000, "a", "yt:video"), status: "idle", networkInterrupted: true },
    ]);
    const { steps } = trackPlays(state, moved(15_000, "b", "seek", true));
    assert.equal(steps.length, 1);
    const end = steps[0] as Extract<PlayStep, { type: "ended" }>;
    assert.equal(end.type, "ended");
    assert.equal(end.play.endReason, "interrupted");
    assert.equal(end.play.listenedMs, 10_000);
    assert.equal(end.byNext, false);
  });
  test("leaving a song that waits for the network while reported as buffering interrupts it (Play Downloaded Songs)", () => {
    const { state } = run([
      playing(1_000, "a", "yt:video"),
      { ...paused(11_000, "a", "yt:video"), status: "buffering", networkInterrupted: true },
    ]);
    const { steps } = trackPlays(state, moved(15_000, "b", "seek"));
    const end = steps[0] as Extract<PlayStep, { type: "ended" }>;
    assert.equal(end.type, "ended");
    assert.equal(end.play.endReason, "interrupted");
    assert.equal(end.play.listenedMs, 10_000);
  });
  test("leaving a song still loading without a network cut is a skip", () => {
    const { state } = run([
      playing(1_000, "a", "yt:video"),
      { ...paused(11_000, "a", "yt:video"), status: "buffering" },
    ]);
    const { steps } = trackPlays(state, moved(15_000, "b", "seek"));
    const end = steps[0] as Extract<PlayStep, { type: "ended" }>;
    assert.equal(end.play.endReason, "skipped");
  });
  test("the player moving on from a song the network cut, its transition missing, interrupts it too", () => {
    const { ended } = run([
      playing(1_000, "a", "yt:video"),
      { ...paused(11_000, "a", "yt:video"), status: "idle", networkInterrupted: true },
      playing(15_000, "b", "2"),
    ]);
    assert.equal(ended.length, 1);
    assert.equal(ended[0]!.endReason, "interrupted");
  });
  test("Next on a song that resumed after the network came back is a skip again", () => {
    const { ended } = run([
      playing(1_000, "a", "yt:video"),
      { ...paused(11_000, "a", "yt:video"), status: "idle", networkInterrupted: true },
      playing(60_000, "a", "yt:video"),
      moved(65_000, "b", "seek", true),
    ]);
    assert.equal(ended.length, 1);
    assert.equal(ended[0]!.endReason, "skipped");
    assert.equal(ended[0]!.listenedMs, 15_000);
  });
  test("a track played through ends as a completed, counted play", () => {
    const { ended } = run([
      playing(1_000, "1", "a"),
      moved(181_000, "2", "auto"),
      playing(181_000, "2", "b"),
    ]);
    assert.deepEqual(ended, [
      {
        trackId: "a",
        context: album,
        startedAt: 1_000,
        listenedMs: 3 * MIN,
        durationMs: 3 * MIN,
        endReason: "completed",
        counted: true,
        source: "phone",
      },
    ]);
  });

  test("skipping in Wave or from the notification ends the play as skipped", () => {
    const { ended, started } = run([
      playing(0, "1", "a"),
      moved(10_000, "2", "sync"),
      playing(10_100, "2", "b"),
      moved(150_100, "3", "seek"),
      playing(150_200, "3", "c"),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason, play.listenedMs, play.counted]),
      [
        ["a", "skipped", 10_000, false],
        ["b", "skipped", 140_000, true],
      ],
    );
    assert.deepEqual(
      started.map((play) => [play.trackId, play.startedAt]),
      [
        ["a", 0],
        ["b", 10_100],
        ["c", 150_200],
      ],
    );
  });

  test("streamed and Library songs are recorded in playback order", () => {
    const { started, ended } = run([
      playing(0, "1", "a"),
      moved(MIN, "2", "auto"),
      playing(MIN, "2", "yt:dQw4w9WgXcQ"),
      moved(5 * MIN, "3", "auto"),
      playing(5 * MIN, "3", "b"),
      moved(8 * MIN, "4", "seek"),
    ]);
    assert.deepEqual(
      started.map((play) => play.trackId),
      ["a", "yt:dQw4w9WgXcQ", "b"],
    );
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason, play.listenedMs]),
      [
        ["a", "completed", MIN],
        ["yt:dQw4w9WgXcQ", "completed", 4 * MIN],
        ["b", "skipped", 3 * MIN],
      ],
    );
  });

  test("a song a Recap plays is never on record, and the queue's songs after it are", () => {
    const { started, ended } = run([
      playing(0, "1", "a", { context: RECAP_PLAY_CONTEXT }),
      moved(MIN, "2", "sync"),
      playing(MIN, "2", "b"),
      moved(4 * MIN, "3", "seek"),
    ]);
    assert.deepEqual(
      started.map((play) => play.trackId),
      ["b"],
    );
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.listenedMs]),
      [["b", 3 * MIN]],
    );
  });

  test("a short song counts when played through, not when skipped before the end", () => {
    const { ended } = run([
      playing(0, "1", "jingle", { durationMs: 10_000 }),
      moved(10_000, "2", "auto"),
      playing(10_000, "2", "jingle", { durationMs: 10_000 }),
      moved(19_000, "3", "sync"),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.endReason, play.listenedMs, play.counted]),
      [
        ["completed", 10_000, true],
        ["skipped", 9_000, false],
      ],
    );
  });

  test("time spent paused isn't listened, and resuming continues the same play", () => {
    const { ended, started } = run([
      playing(0, "1", "a"),
      paused(30_000, "1", "a"),
      playing(100_000, "1", "a"),
      moved(130_000, "2", "sync"),
    ]);
    assert.equal(started.length, 1);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.startedAt, play.listenedMs]),
      [["a", 0, 60_000]],
    );
  });

  test("the last track playing to its end is completed; playing it again is a new play", () => {
    const { ended, started } = run([
      playing(0, "9", "z"),
      { ...paused(180_000, "9", "z"), status: "ended" },
      { ...paused(181_000, "9", "z"), status: "ended" },
      playing(200_000, "9", "z"),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason, play.listenedMs]),
      [["z", "completed", 180_000]],
    );
    assert.deepEqual(
      started.map((play) => play.startedAt),
      [0, 200_000],
    );
  });

  test("each pass of a repeated track is a completed play of its own", () => {
    const { ended, started } = run([
      playing(0, "1", "a"),
      moved(180_000, "1", "repeat"),
      playing(180_000, "1", "a"),
      moved(200_000, "2", "sync"),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.startedAt, play.endReason, play.listenedMs]),
      [
        ["a", 0, "completed", 180_000],
        ["a", 180_000, "skipped", 20_000],
      ],
    );
    assert.equal(started.length, 2);
  });

  test("the player failing mid-play ends the play as interrupted", () => {
    const { ended, state } = run([
      playing(0, "1", "a"),
      { ...paused(45_000, "1", "a"), status: "idle" },
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason, play.listenedMs]),
      [["a", "interrupted", 45_000]],
    );
    assert.equal(state.play, null);
  });

  test("the player passing over a file that broke interrupts its play, never a skip by Next", () => {
    const passOver = moved(10_000, "2", "error", true);
    // A 12-second song that broke before its end doesn't count.
    const start = trackPlays(EMPTY_PLAY_TRACKER, playing(0, "1", "a", { durationMs: 12_000 }));
    const { state, steps } = trackPlays(start.state, passOver);
    assert.deepEqual(
      steps.map((step) => [step.type, step.play.endReason, step.play.counted]),
      [["ended", "interrupted", false]],
    );
    assert.equal(steps[0]?.type === "ended" && steps[0].byNext, false);
    assert.equal(state.play, null);
    // A file that never opened has no play to end.
    assert.deepEqual(trackPlays(EMPTY_PLAY_TRACKER, passOver).steps, []);
  });

  test("the player stopping after a pause ends the play as stopped", () => {
    const { ended } = run([
      playing(0, "1", "a"),
      paused(45_000, "1", "a"),
      { ...paused(300_000, "1", "a"), status: "idle" },
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason, play.listenedMs]),
      [["a", "stopped", 45_000]],
    );
  });

  test("going back to the start of the track ends the play as skipped; the replay is a new play", () => {
    // "Previous" after three seconds, from Wave, the notification or a headset.
    const { ended, started } = run([
      playing(0, "1", "a"),
      seeked(60_000, "1", 60_000, 0),
      playing(60_100, "1", "a"),
      moved(80_100, "2", "sync"),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.startedAt, play.endReason, play.listenedMs]),
      [
        ["a", 0, "skipped", 60_000],
        ["a", 60_100, "skipped", 20_000],
      ],
    );
    assert.equal(started.length, 2);
  });

  test("seeking elsewhere in the track, even near its start, goes on with the same play", () => {
    const { ended, started } = run([
      playing(0, "1", "a"),
      seeked(30_000, "1", 30_000, 120_000),
      seeked(40_000, "1", 130_000, 5_000),
      // Another entry's seek is for the transition to tell.
      seeked(55_000, "2", 20_000, 0),
      moved(60_000, "2", "sync"),
    ]);
    assert.equal(started.length, 1);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason, play.listenedMs]),
      [["a", "skipped", 60_000]],
    );
  });

  test("going back to the start right after it started isn't a replay", () => {
    const { ended, started } = run([
      playing(0, "1", "a"),
      seeked(800, "1", 800, 0),
      moved(30_000, "2", "sync"),
    ]);
    assert.equal(started.length, 1);
    assert.deepEqual(
      ended.map((play) => play.listenedMs),
      [30_000],
    );
  });

  test("takes the track's length once the player knows it", () => {
    const { ended } = run([
      playing(0, "1", "a", { durationMs: null }),
      playing(500, "1", "a", { durationMs: 100_000 }),
      moved(60_000, "2", "sync"),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.durationMs, play.counted]),
      [[100_000, true]],
    );
  });

  test("another entry showing up without a transition ends the play as skipped", () => {
    const { ended, started } = run([playing(0, "1", "a"), playing(10_000, "2", "b")]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason, play.listenedMs]),
      [["a", "skipped", 10_000]],
    );
    assert.deepEqual(
      started.map((play) => [play.trackId, play.startedAt]),
      [
        ["a", 0],
        ["b", 10_000],
      ],
    );
  });
});

describe("playSoFar", () => {
  test("a play still going on is on record as interrupted, should Wave's process die", () => {
    const { state, started } = run([playing(0, "1", "a")]);
    assert.deepEqual(
      started.map((play) => [play.endReason, play.listenedMs, play.counted]),
      [["interrupted", 0, false]],
    );
    const soFar = playSoFar(state, 100_000);
    assert.deepEqual(
      [soFar?.trackId, soFar?.endReason, soFar?.listenedMs, soFar?.counted],
      ["a", "interrupted", 100_000, true],
    );
  });

  test("a paused play is on record as stopped, with what was listened before the pause", () => {
    const { state } = run([playing(0, "1", "a"), paused(50_000, "1", "a")]);
    const soFar = playSoFar(state, 400_000);
    assert.deepEqual([soFar?.endReason, soFar?.listenedMs], ["stopped", 50_000]);
  });

  test("there is nothing on record before anything plays", () => {
    assert.equal(playSoFar(EMPTY_PLAY_TRACKER, 1_000), null);
    assert.equal(playSoFar(run([paused(0, "1", "a")]).state, 1_000), null);
  });
});

describe("play source", () => {
  test("a play records where its playback was started from, through to its end", () => {
    const { started, ended } = run([
      playing(0, "1", "a", { source: "auto" }),
      moved(180_000, "2", "auto"),
      playing(180_000, "2", "b", { source: "phone" }),
      moved(200_000, "3", "sync"),
    ]);
    assert.deepEqual(
      started.map((play) => [play.trackId, play.source]),
      [
        ["a", "auto"],
        ["b", "phone"],
      ],
    );
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.source]),
      [
        ["a", "auto"],
        ["b", "phone"],
      ],
    );
  });

  test("a play picked back up after a JS restart keeps the source on record", () => {
    const { state } = pickUpPlay(
      {
        trackId: "a",
        context: album,
        startedAt: 0,
        listenedMs: 60_000,
        durationMs: 3 * MIN,
        endReason: "interrupted",
        counted: false,
        source: "auto",
      },
      playing(70_000, "1", "a"),
      null,
    );
    assert.equal(playSoFar(state, 80_000)?.source, "auto");
  });
});

describe("queueSourceAfter", () => {
  const play = { type: "play", trackIds: ["a"], context: album } as const;

  test("starting playback credits whoever started it", () => {
    assert.equal(queueSourceAfter("phone", play, "auto"), "auto");
    assert.equal(queueSourceAfter("auto", play, "phone"), "phone");
  });

  test("skips, mode changes and queue edits keep the source of the playback going on", () => {
    assert.equal(queueSourceAfter("auto", { type: "next" }, "phone"), "auto");
    assert.equal(queueSourceAfter("auto", { type: "jumpTo", key: "2" }, "phone"), "auto");
    assert.equal(
      queueSourceAfter("auto", { type: "addToQueue", trackIds: ["b"] }, "phone"),
      "auto",
    );
    assert.equal(queueSourceAfter("phone", { type: "setShuffle", on: true }, "auto"), "phone");
  });
});

describe("keptPlayingEntry", () => {
  test("when the player kept playing through a JS restart, its play on record goes on", () => {
    assert.equal(keptPlayingEntry("3", { resumedByPlayer: false }), "3");
  });

  test("when the player resumed the saved queue after a cold start, its plays are new ones", () => {
    assert.equal(keptPlayingEntry("3", { resumedByPlayer: true }), null);
  });

  test("with nothing current, no play goes on", () => {
    assert.equal(keptPlayingEntry(null, { resumedByPlayer: false }), null);
  });
});

describe("pickUpPlay", () => {
  test("JS reopening during a network wait picks up the existing play", () => {
    const { ended } = run([
      playing(1_000, "a", "yt:video"),
      paused(21_000, "a", "yt:video"),
      { ...paused(22_000, "a", "yt:video"), status: "idle" },
    ]);
    const signal = {
      ...paused(60_000, "a", "yt:video"),
      status: "idle",
      networkInterrupted: true,
    } as const;
    const { state } = pickUpPlay(ended[0]!, signal, null);
    assert.notEqual(state.play, null);
    const result = run(
      [playing(61_000, "a", "yt:video"), { ...paused(81_000, "a", "yt:video"), status: "ended" }],
      state,
    );
    assert.equal(result.started.length, 0);
    assert.equal(result.ended[0]!.listenedMs, 40_000);
  });
  /** What was on record for a play of `a` when Wave's JS went away. */
  const recorded = (overrides: Partial<PlayEvent> = {}): PlayEvent => ({
    trackId: "a",
    context: album,
    startedAt: 0,
    listenedMs: 60_000,
    durationMs: 3 * MIN,
    endReason: "interrupted",
    counted: false,
    source: "phone",
    ...overrides,
  });

  /** Resumes `play`, failing the test when it isn't picked back up. */
  const resume = (play: PlayEvent, signal: StateSignal): PlayTrackerState => {
    const { state, steps } = pickUpPlay(play, signal, null);
    assert.ok(state.play, "the play is picked back up");
    assert.deepEqual(steps, []);
    return state;
  };

  test("a play the player kept going while JS restarted goes on, so the whole listen counts", () => {
    const resumed = resume(recorded(), playing(70_000, "1", "a"));
    const { started, ended } = run(
      [playing(70_500, "1", "a"), moved(100_000, "2", "auto")],
      resumed,
    );
    assert.equal(started.length, 0);
    assert.deepEqual(ended, [
      {
        trackId: "a",
        context: album,
        startedAt: 0,
        listenedMs: 90_000,
        durationMs: 3 * MIN,
        endReason: "completed",
        counted: true,
        source: "phone",
      },
    ]);
  });

  test("a paused play stays paused until the player resumes it", () => {
    const resumed = resume(
      recorded({ endReason: "stopped", listenedMs: 50_000 }),
      paused(400_000, "1", "a"),
    );
    assert.equal(playSoFar(resumed, 500_000)?.listenedMs, 50_000);
    const { ended } = run([playing(500_000, "1", "a"), moved(510_000, "2", "sync")], resumed);
    assert.deepEqual(
      ended.map((play) => [play.startedAt, play.listenedMs]),
      [[0, 60_000]],
    );
  });

  test("a play that had ended, or of another track or context, isn't picked back up", () => {
    const none = (play: PlayEvent, signal: StateSignal): void =>
      assert.deepEqual(pickUpPlay(play, signal, null), { state: EMPTY_PLAY_TRACKER, steps: [] });
    none(recorded({ endReason: "completed" }), playing(1, "1", "a"));
    none(recorded({ endReason: "skipped" }), playing(1, "1", "a"));
    none(recorded(), playing(1, "1", "b"));
    none(recorded(), playing(1, "1", "a", { context: null }));
    none(recorded({ context: null }), playing(1, "1", "a"));
    none(recorded(), { ...playing(1, "1", "a"), status: "idle" });
    none(recorded(), { ...playing(1, "1", "a"), track: null });
  });

  /** The play going on once JS is back at `signal`: its start, its listening then, and whether it is new. */
  const back = (
    play: PlayEvent | null,
    signal: StateSignal,
    heard: PlayerListening,
  ): readonly [startedAt: number, listenedMs: number, isNew: boolean] | null => {
    const { state, steps } = pickUpPlay(play, signal, heard);
    const now = playSoFar(state, signal.at);
    return now === null ? null : [now.startedAt, now.listenedMs, steps.length > 0];
  };
  const early = recorded({ listenedMs: 2_000 });

  test("what the player played while JS was away counts, and its pauses don't", () => {
    const at = playing(62_000, "1", "a");
    const straight = { startedAt: 0, listenedMs: 0, playingSince: 0 };
    assert.deepEqual(back(early, at, straight), [0, 62_000, false]);
    const withPause = { startedAt: 0, listenedMs: 30_000, playingSince: 50_000 };
    assert.deepEqual(back(early, at, withPause), [0, 42_000, false]);
    const nowPaused = { startedAt: 0, listenedMs: 30_000, playingSince: null };
    assert.deepEqual(back(early, paused(62_000, "1", "a"), nowPaused), [0, 30_000, false]);
  });

  test("a song that ended while JS was away was played through", () => {
    const heard = { startedAt: 0, listenedMs: 180_000, playingSince: null };
    const signal: StateSignal = { ...paused(200_000, "1", "a"), status: "ended" };
    const { ended } = run([signal], pickUpPlay(early, signal, heard).state);
    assert.deepEqual(
      ended.map((play) => [play.listenedMs, play.endReason, play.counted]),
      [[180_000, "completed", true]],
    );
    // Its end is on record already.
    assert.equal(back(null, signal, heard), null);
  });

  test("the play is the same though its context changed or JS saw it start a little early", () => {
    const heard = { startedAt: 40, listenedMs: 0, playingSince: 40 };
    const signal = playing(60_000, "1", "a", { context: null });
    assert.deepEqual(back(recorded({ listenedMs: 0 }), signal, heard), [0, 59_960, false]);
  });

  test("what the player played before the play on record isn't counted again", () => {
    // Previous took the song back to its start at 100 s, which started another play.
    const replayed = recorded({ startedAt: 100_000, listenedMs: 5_000 });
    const at = playing(130_000, "1", "a");
    const straight = { startedAt: 0, listenedMs: 0, playingSince: 0 };
    assert.deepEqual(back(replayed, at, straight), [100_000, 30_000, false]);
    const withPause = { startedAt: 0, listenedMs: 110_000, playingSince: 120_000 };
    assert.deepEqual(back(replayed, at, withPause), [100_000, 20_000, false]);
  });

  test("a song the player went on to, or a repeat, has a play of its own from its real start", () => {
    const heard = { startedAt: 180_000, listenedMs: 0, playingSince: 180_000 };
    assert.deepEqual(back(early, playing(240_000, "2", "b"), heard), [180_000, 60_000, true]);
    assert.deepEqual(back(early, playing(240_000, "1", "a"), heard), [180_000, 60_000, true]);
    assert.deepEqual(back(null, playing(240_000, "1", "a"), heard), [180_000, 60_000, true]);
    const nowPaused = { startedAt: 180_000, listenedMs: 20_000, playingSince: null };
    assert.deepEqual(back(early, paused(240_000, "2", "b"), nowPaused), [180_000, 20_000, true]);
  });

  test("a repeat that starts just after the play on record was last saved is another play (#2775)", () => {
    const saved = recorded({ listenedMs: 17_500, durationMs: 18_000 });
    const heard = { startedAt: 18_000, listenedMs: 0, playingSince: 18_000 };
    assert.deepEqual(back(saved, playing(19_000, "1", "a"), heard), [18_000, 1_000, true]);
  });

  test("a Recap's music has no play", () => {
    const signal = playing(60_000, "1", "a", { context: RECAP_PLAY_CONTEXT });
    assert.equal(back(null, signal, { startedAt: 0, listenedMs: 0, playingSince: 0 }), null);
  });
});

const counted = (
  listenedMs: number,
  durationMs: number | null,
  endReason: PlayEvent["endReason"] = "skipped",
): boolean => isCountedPlay({ listenedMs, durationMs, endReason });

describe("isCountedPlay", () => {
  test("counts a play listened to for more than 15 seconds", () => {
    assert.equal(counted(15_001, 3 * MIN), true);
    assert.equal(counted(15_000, 3 * MIN), false);
    assert.equal(counted(14_000, 3 * MIN, "stopped"), false);
  });

  test("counts more than 15 seconds whatever the track's length, known or not", () => {
    assert.equal(counted(16_000, 20 * MIN, "interrupted"), true);
    assert.equal(counted(16_000, null), true);
    assert.equal(counted(15_000, null), false);
  });

  test("counts a song of 15 seconds or less once it's played to the end", () => {
    assert.equal(counted(15_000, 15_000, "completed"), true);
    assert.equal(counted(8_000, 8_000, "completed"), true);
  });

  test("doesn't count a short song skipped, stopped or cut short before the end", () => {
    assert.equal(counted(7_000, 8_000, "skipped"), false);
    assert.equal(counted(7_000, 8_000, "stopped"), false);
    assert.equal(counted(7_000, 8_000, "interrupted"), false);
  });

  test("a longer song played to the end still needs more than 15 seconds of listening", () => {
    assert.equal(counted(10_000, 3 * MIN, "completed"), false);
    assert.equal(counted(10_000, null, "completed"), false);
  });

  test("never counts a play that wasn't listened to", () => {
    assert.equal(counted(0, 10_000, "completed"), false);
  });
});

/** Entry [key] went silent, or was cut off, in the fade numbered [fade]. */
const fadeEnded = (at: number, key: string, fade?: number): PlaybackSignal => ({
  type: "fadeEnded",
  at,
  key,
  ...(fade === undefined ? {} : { fade }),
});

/** The player moved to entry [key] as the fade numbered [fade] started. */
const fadedInto = (at: number, key: string, fade: number): PlaybackSignal => ({
  type: "transition",
  at,
  key,
  reason: "crossfade",
  fade,
});

describe("trackPlays with crossfade", () => {
  /** Song "a" (entry 1) plays from 1 s; at 176 s it starts fading into "b" (entry 2). */
  const overlap: readonly PlaybackSignal[] = [
    playing(1000, "1", "a"),
    moved(176_000, "2", "crossfade"),
    playing(176_000, "2", "b"),
  ];
  test("the next song's play starts with the overlap, and the outgoing one ends when its fade does", () => {
    const during = run(overlap);
    assert.deepEqual(
      during.started.map((play) => play.trackId),
      ["a", "b"],
    );
    assert.deepEqual(during.ended, []);

    const after = run([fadeEnded(181_000, "1")], during.state);
    assert.deepEqual(
      after.ended.map((play) => [play.trackId, play.endReason, play.listenedMs, play.counted]),
      [["a", "completed", 180_000, true]],
    );
    assert.equal(playSoFar(after.state, 181_000)?.trackId, "b");
  });

  test("the outgoing song's progress is kept until its fade ends", () => {
    const { state } = run(overlap);
    const fading = fadingPlaySoFar(state, 178_000);
    assert.equal(fading?.trackId, "a");
    assert.equal(fading?.listenedMs, 177_000);
    assert.equal(fadingPlaySoFar(run([fadeEnded(181_000, "1")], state).state, 182_000), null);
  });

  test("pausing during the overlap pauses both songs' listening time", () => {
    const { ended, state } = run([
      ...overlap,
      paused(178_000, "2", "b"),
      playing(188_000, "2", "b"),
      fadeEnded(191_000, "1"),
    ]);
    assert.equal(ended[0]?.listenedMs, 180_000);
    assert.equal(playSoFar(state, 191_000)?.listenedMs, 5000);
  });

  test("skipping during the overlap ends both: the outgoing song completed, the next one skipped", () => {
    const { ended } = run([...overlap, moved(178_000, "3", "seek"), playing(178_000, "3", "c")]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason, play.listenedMs]),
      [
        ["a", "completed", 177_000],
        ["b", "skipped", 2000],
      ],
    );
  });

  test("playback going away during the overlap cuts both songs short", () => {
    const { ended, state } = run([...overlap, { ...paused(178_000, "2", "b"), status: "idle" }]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason]),
      [
        ["a", "interrupted"],
        ["b", "interrupted"],
      ],
    );
    assert.equal(fadingPlaySoFar(state, 179_000), null);
  });

  test("the outgoing song goes on to its fade's end when the next one won't play", () => {
    const broken: PlaybackSignal = {
      ...paused(178_000, "2", "b"),
      status: "idle",
      fadePlaying: true,
    };
    const ends = (signals: readonly PlaybackSignal[]) =>
      run([...overlap, ...signals]).ended.map((play) => [
        play.trackId,
        play.endReason,
        play.listenedMs,
      ]);
    const both = [
      ["b", "interrupted", 2000],
      ["a", "completed", 180_000],
    ];
    const next = playing(178_100, "3", "c");
    assert.deepEqual(
      ends([broken, moved(178_050, "3", "error"), next, fadeEnded(181_000, "1")]),
      both,
    );
    // The failure itself may never be reported, and there may be no song left to go on to.
    assert.deepEqual(ends([moved(178_000, "3", "error"), next, fadeEnded(181_000, "1")]), both);
    assert.deepEqual(ends([broken, fadeEnded(181_000, "1")]), both);
  });

  test("a fade that ended before its move was reported ends the outgoing play there (#2754)", () => {
    const { started, ended, state } = run([
      playing(0, "1", "a", { durationMs: 18_000 }),
      // Smart Crossfade joined them back to back: nothing was left to fade.
      fadeEnded(18_000, "1", 1),
      fadedInto(18_020, "2", 1),
      playing(18_020, "2", "b", { durationMs: 14_000 }),
      fadeEnded(32_020, "2", 2),
      fadedInto(32_040, "3", 2),
      playing(32_040, "3", "c"),
    ]);
    assert.deepEqual(
      started.map((play) => play.trackId),
      ["a", "b", "c"],
    );
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason, play.listenedMs, play.counted]),
      [
        ["a", "completed", 18_000, true],
        ["b", "completed", 14_000, true],
      ],
    );
    assert.equal(fadingPlaySoFar(state, 33_000), null);
  });

  test("a fade's end counts however long after it its move is reported", () => {
    // JS was held up for 12 s across the join.
    const { ended } = run([
      playing(0, "1", "a", { durationMs: 18_000 }),
      fadeEnded(18_000, "1", 1),
      fadedInto(30_000, "2", 1),
      playing(30_000, "2", "b"),
      moved(48_000, "3", "auto"),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason, play.listenedMs]),
      [
        ["a", "completed", 18_000],
        ["b", "completed", 18_000],
      ],
    );
  });

  test("the end of another entry's fade takes nothing from the song playing, the same song too", () => {
    for (const trackId of ["b", "a"]) {
      const { ended } = run([
        playing(174_000, "2", trackId),
        fadeEnded(174_010, "1", 1),
        fadedInto(183_000, "3", 2),
        playing(183_000, "3", "c"),
        fadeEnded(188_000, "2", 2),
      ]);
      assert.deepEqual(
        ended.map((play) => [play.trackId, play.listenedMs]),
        [[trackId, 14_000]],
      );
    }
  });

  test("the end of an entry's fade takes nothing from the same entry played again", () => {
    // Previous during the overlap: the app hears of the move back before the service cuts the fade.
    const { ended } = run([
      ...overlap.slice(0, 1),
      fadedInto(176_000, "2", 1),
      playing(176_000, "2", "b"),
      moved(178_000, "1", "seek"),
      playing(178_000, "1", "a"),
      fadeEnded(178_010, "1", 1),
      fadedInto(187_000, "2", 2),
      playing(187_000, "2", "b"),
      fadeEnded(192_000, "1", 2),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.listenedMs]),
      [
        ["a", 177_000],
        ["b", 2000],
        ["a", 14_000],
      ],
    );
  });

  test("a fade told with no number ends only the song fading out", () => {
    // The desktop tells a fade's start before its end, so it numbers none.
    const { ended } = run([
      playing(0, "1", "a"),
      fadeEnded(10, "1"),
      moved(180_000, "2", "crossfade"),
      playing(180_000, "2", "b"),
      fadeEnded(180_010, "3"),
      fadeEnded(185_000, "1"),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.listenedMs]),
      [["a", 185_000]],
    );
  });

  test("a song repeated or sought back before a join with no fade counts all it was heard", () => {
    const { ended } = run([
      playing(0, "1", "a", { durationMs: 18_000 }),
      moved(18_000, "1", "repeat"),
      playing(18_000, "1", "a", { durationMs: 18_000 }),
      // Back from 12 s to 6 s, then a pause: 24 s heard of an 18 s song.
      seeked(30_000, "1", 12_000, 6_000),
      paused(31_000, "1", "a"),
      playing(41_000, "1", "a", { durationMs: 18_000 }),
      fadeEnded(52_000, "1", 1),
      fadedInto(52_020, "2", 1),
      playing(52_020, "2", "b"),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason, play.listenedMs]),
      [
        ["a", "completed", 18_000],
        ["a", "completed", 24_000],
      ],
    );
  });

  test("a song sought back, then faded over a pause, counts only what it was heard", () => {
    const { ended, state } = run([
      playing(0, "1", "a", { durationMs: 18_000 }),
      seeked(12_000, "1", 12_000, 6_000),
      moved(22_000, "2", "crossfade"),
      playing(22_000, "2", "b"),
      paused(23_000, "2", "b"),
      playing(33_000, "2", "b"),
      fadeEnded(34_000, "1"),
      paused(40_000, "2", "b"),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.listenedMs]),
      [["a", 24_000]],
    );
    assert.equal(playSoFar(state, 50_000)?.listenedMs, 8_000);
  });

  test("a skip whose cut fade is told first ends the outgoing play at the cut", () => {
    const { ended } = run([
      ...overlap,
      fadeEnded(178_000, "1"),
      moved(178_020, "3", "seek", true),
      playing(178_020, "3", "c"),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.endReason, play.listenedMs]),
      [
        ["a", "completed", 177_000],
        ["b", "skipped", 2020],
      ],
    );
  });

  test("the end of a fade from before JS picked the player up takes nothing from the song playing", () => {
    const { ended } = run([
      playing(0, "2", "b"),
      fadeEnded(3_000, "1", 1),
      fadedInto(176_000, "3", 2),
      playing(176_000, "3", "c"),
      fadeEnded(180_000, "2", 2),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.listenedMs]),
      [["b", 180_000]],
    );
  });

  test("a streamed song remains on record while fading into a Library song", () => {
    const { started, ended } = run([
      playing(1000, "1", "yt:abc"),
      moved(176_000, "2", "crossfade"),
      playing(176_000, "2", "b"),
      fadeEnded(181_000, "1"),
    ]);
    assert.deepEqual(
      started.map((play) => play.trackId),
      ["yt:abc", "b"],
    );
    assert.deepEqual(
      ended.map((play) => [play.trackId, play.listenedMs, play.counted]),
      [["yt:abc", 180_000, true]],
    );
  });
});

/** Every step the signals give, in order. */
const stepsOf = (signals: readonly PlaybackSignal[]): PlayStep[] => {
  let state = EMPTY_PLAY_TRACKER;
  const steps: PlayStep[] = [];
  for (const signal of signals) {
    const result = trackPlays(state, signal);
    state = result.state;
    steps.push(...result.steps);
  }
  return steps;
};

/** The ends among [steps], as [kind, trackId, endReason, byNext]. */
const endsOf = (steps: readonly PlayStep[]) =>
  steps.flatMap((step) =>
    step.type === "started"
      ? []
      : [[step.type, step.play.trackId, step.play.endReason, step.byNext]],
  );

describe("how a play ended, for its listeners", () => {
  test("streamed play ends reach listeners once, including short skips", () => {
    const steps = stepsOf([
      playing(0, "1", "yt:abc"),
      moved(10_000, "2", "seek", true),
      playing(10_000, "2", "yt:def"),
      moved(200_000, "3", "auto"),
      playing(200_000, "3", "b"),
    ]);
    assert.deepEqual(endsOf(steps), [
      ["ended", "yt:abc", "skipped", true],
      ["ended", "yt:def", "completed", false],
    ]);
    assert.deepEqual(
      steps.flatMap((step) => (step.type === "ended" ? [step.play.counted] : [])),
      [false, true],
    );
    assert.deepEqual(
      steps.filter((step) => step.type === "started").map((step) => step.play.trackId),
      ["yt:abc", "yt:def", "b"],
    );
  });

  test("a streamed song saves progress under the same counted threshold", () => {
    const { state } = run([playing(0, "1", "yt:abc")]);
    assert.equal(playSoFar(state, 5_000)?.listenedMs, 5_000);
    assert.equal(playSoFar(state, 15_000)?.counted, false);
    assert.equal(playSoFar(state, 15_001)?.counted, true);
  });

  test("tells a Next apart from Previous, picking another entry and a replay", () => {
    const steps = stepsOf([
      playing(0, "1", "a"),
      moved(5_000, "2", "sync", true),
      playing(5_000, "2", "b"),
      moved(8_000, "1", "sync"),
      playing(8_000, "1", "a"),
      seeked(14_000, "1", 6_000, 0),
      playing(14_000, "1", "a"),
      moved(20_000, "5", "seek"),
    ]);
    assert.deepEqual(endsOf(steps), [
      ["ended", "a", "skipped", true],
      ["ended", "b", "skipped", false],
      ["ended", "a", "skipped", false],
      ["ended", "a", "skipped", false],
    ]);
  });

  test("a song that plays through to the following one isn't ended by Next", () => {
    const steps = stepsOf([playing(0, "1", "a"), moved(180_000, "2", "auto", true)]);
    assert.deepEqual(endsOf(steps), [["ended", "a", "completed", false]]);
  });
});

/** [state] after [commands], in order. */
const queueAfter = (state: QueueState, ...commands: QueueCommand[]): QueueState =>
  commands.reduce((current, command) => reduceQueue(current, command).state, state);

describe("movedToFollowing", () => {
  const context = { kind: "album", id: "7" } as const;
  const queue = queueAfter(EMPTY_QUEUE, {
    type: "play",
    trackIds: ["a", "b", "c", "d"],
    startIndex: 1,
    context,
  });
  const key = (trackId: string): string =>
    queue.entries.find((entry) => entry.trackId === trackId)!.key;

  test("is the move to the entry right after the one left: Next", () => {
    assert.equal(movedToFollowing(queue, key("b"), key("c")), true);
    assert.equal(movedToFollowing(queueAfter(queue, { type: "next" }), key("b"), key("c")), true);
  });

  test("isn't a move back, a jump further on, or from an entry no longer queued", () => {
    assert.equal(movedToFollowing(queue, key("b"), key("a")), false);
    assert.equal(movedToFollowing(queue, key("b"), key("d")), false);
    assert.equal(movedToFollowing(queue, "gone", key("c")), false);
    assert.equal(movedToFollowing(queue, null, key("c")), false);
    assert.equal(movedToFollowing(queue, key("b"), null), false);
  });
});

describe("playEndPending", () => {
  test("a play still open on another entry than the current one is yet to end", () => {
    const { state } = run([playing(0, "1", "a")]);
    assert.equal(playEndPending(state, "1"), false);
    assert.equal(playEndPending(state, "2"), true);
    assert.equal(playEndPending(EMPTY_PLAY_TRACKER, "2"), false);
  });

  test("so is a streamed song's play, and a song fading out", () => {
    assert.equal(playEndPending(run([playing(0, "1", "yt:abc")]).state, "2"), true);
    const { state } = run([
      playing(0, "1", "a", { durationMs: 180_000 }),
      moved(176_000, "2", "crossfade"),
      playing(176_000, "2", "b"),
    ]);
    assert.equal(playEndPending(state, "2"), true);
    assert.equal(playEndPending(trackPlays(state, fadeEnded(181_000, "1")).state, "2"), false);
  });
});

describe("event-only playback reports", () => {
  test("counts listening across long report gaps, excluding pauses and buffering and adding no time for a seek", () => {
    const { ended } = run([
      playing(10_000, "1", "a"),
      { ...paused(30_000, "1", "a"), status: "buffering" },
      playing(90_000, "1", "a"),
      paused(100_000, "1", "a"),
      playing(200_000, "1", "a"),
      seeked(205_000, "1", 15_000, 120_000),
      playing(205_000, "1", "a"),
      moved(215_000, "2", "sync", true),
    ]);
    assert.deepEqual(
      ended.map((play) => [play.listenedMs, play.counted, play.endReason]),
      [[45_000, true, "skipped"]],
    );
  });

  test("a short song completed with only start and transition events counts exactly once", () => {
    const { started, ended } = run([
      playing(1_000, "1", "a", { durationMs: 8_000 }),
      moved(9_000, "2", "auto"),
    ]);
    assert.equal(started.length, 1);
    assert.deepEqual(
      ended.map((play) => [play.listenedMs, play.counted, play.endReason]),
      [[8_000, true, "completed"]],
    );
  });
});
