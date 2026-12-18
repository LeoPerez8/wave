import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  EMPTY_QUEUE,
  applyPlayerSync,
  planPlayerSync,
  playerQueueWindow,
  answerPlayingWalk,
  reduceQueue,
  settleUnsearched,
  startApplied,
  startPlayingWalk,
  unsearchedTrackId,
  type PlayerList,
  type QueueCommand,
  type QueueState,
  type UnsearchedSong,
} from "./index.ts";

const context = { kind: "search", id: null } as const;

const EMPTY_PLAYER: PlayerList = { keys: [], currentKey: null };

/** Plays [trackIds] from [startIndex], starting that song at [startPositionMs]. */
const playAt = (
  state: QueueState,
  trackIds: readonly string[],
  startIndex: number,
  startPositionMs?: number,
): QueueState =>
  reduceQueue(state, { type: "play", trackIds, startIndex, context, startPositionMs }).state;

const touch: UnsearchedSong = {
  title: "Touch",
  artists: ["Daft Punk"],
  album: "Random Access Memories",
  durationMs: 300_000,
  artworkUrl: null,
};

/** Touch's search, found on YT Music. */
const touchFound = settleUnsearched(touch, {
  ok: true,
  songs: [
    {
      videoId: "touch",
      title: "Touch",
      artists: ["Daft Punk"],
      album: null,
      durationMs: 300_000,
      artworkUrl: null,
      explicit: false,
    },
  ],
});

/** Don't play explicit, passing over song "7". */
const passExplicit = (trackId: string): boolean => trackId === "7";

/** [command] on [before], up to the search of its playing song. */
const searchFor = (before: QueueState, command: QueueCommand) => {
  const step = startPlayingWalk(before, command, reduceQueue(before, command), null);
  if (step.kind !== "search") return assert.fail(`expected a search, got ${step.kind}`);
  return step;
};

/** The steps that bring [player] in line with [state], its pending start included. */
const plan = (player: PlayerList, state: QueueState) =>
  planPlayerSync(player, playerQueueWindow(state)!, state.pendingStart ?? null);

describe("a play that starts its song at a position", () => {
  test("loads the song at that position", () => {
    const state = playAt(EMPTY_QUEUE, ["7"], 0, 100_000);
    assert.deepEqual(plan(EMPTY_PLAYER, state), [
      { type: "replace", keys: ["1"], index: 0, positionMs: 100_000 },
    ]);
  });

  test("is spent once the player loaded it: syncing again doesn't move the song", () => {
    const state = playAt(EMPTY_QUEUE, ["7", "8"], 0, 100_000);
    const player = applyPlayerSync(EMPTY_PLAYER, plan(EMPTY_PLAYER, state));
    const loaded = startApplied(state, player);
    assert.equal(loaded.pendingStart, undefined);
    assert.deepEqual(plan(player, loaded), []);
  });

  test("waits while the player hasn't loaded the song", () => {
    const state = playAt(EMPTY_QUEUE, ["7"], 0, 100_000);
    assert.equal(startApplied(state, EMPTY_PLAYER), state);
  });

  test("seeks the song the player holds already to the position", () => {
    const before = playAt(EMPTY_QUEUE, ["7", "8"], 0);
    const player = applyPlayerSync(EMPTY_PLAYER, plan(EMPTY_PLAYER, before));
    // A Magic Queue from the song playing keeps it and replaces Up Next.
    const state = reduceQueue(before, {
      type: "play",
      trackIds: ["7", "9"],
      startIndex: 0,
      context,
      keepCurrentAndReplaceUpNext: { trackId: "7" },
      startPositionMs: 100_000,
    }).state;
    assert.deepEqual(plan(player, state), [
      { type: "seek", key: "1", index: 0, positionMs: 100_000 },
      { type: "edit", at: 1, removeCount: 1, insertKeys: ["3"] },
    ]);
  });

  test("a streamed song searched first starts at the position once it's found", () => {
    const command: QueueCommand = {
      type: "play",
      trackIds: [unsearchedTrackId(touch)],
      startIndex: 0,
      context,
      startPositionMs: 100_000,
    };
    const searching = searchFor(EMPTY_QUEUE, command);
    // The player waits for the search: nothing to load yet.
    assert.equal(playerQueueWindow(searching.state), null);
    const found = answerPlayingWalk(searching.walk, touchFound);
    if (found.kind !== "go") return assert.fail(`expected go, got ${found.kind}`);
    assert.deepEqual(plan(EMPTY_PLAYER, found.state), [
      { type: "replace", keys: ["1"], index: 0, positionMs: 100_000 },
    ]);
  });

  test("a skip before the player loaded the song drops the position", () => {
    const state = playAt(EMPTY_QUEUE, ["7", "8"], 0, 100_000);
    const skipped = reduceQueue(state, { type: "next" }).state;
    assert.equal(skipped.pendingStart, undefined);
    assert.deepEqual(plan(EMPTY_PLAYER, skipped), [
      { type: "replace", keys: ["1", "2"], index: 1 },
    ]);
  });

  test("another play doesn't carry the position", () => {
    const state = playAt(EMPTY_QUEUE, ["7"], 0, 100_000);
    const replayed = playAt(state, ["8", "9"], 1);
    assert.equal(replayed.pendingStart, undefined);
  });

  test("another play keeping the song doesn't carry the position either", () => {
    const state = playAt(EMPTY_QUEUE, ["7", "8"], 0, 100_000);
    // A Magic Queue from the song playing keeps its entry and replaces Up Next.
    const kept = reduceQueue(state, {
      type: "play",
      trackIds: ["7", "9"],
      startIndex: 0,
      context,
      keepCurrentAndReplaceUpNext: { trackId: "7" },
    }).state;
    assert.equal(kept.pendingStart, undefined);
  });

  test("a play without a position starts the song at its start", () => {
    const state = playAt(EMPTY_QUEUE, ["7"], 0);
    assert.equal(state.pendingStart, undefined);
    assert.deepEqual(plan(EMPTY_PLAYER, state), [{ type: "replace", keys: ["1"], index: 0 }]);
  });

  test("a tapped song passed over gives way at its start: the position was its own", () => {
    const state = reduceQueue(
      EMPTY_QUEUE,
      { type: "play", trackIds: ["7", "8"], startIndex: 0, context, startPositionMs: 100_000 },
      Math.random,
      undefined,
      passExplicit,
    ).state;
    assert.deepEqual(plan(EMPTY_PLAYER, state), [{ type: "replace", keys: ["1"], index: 0 }]);
  });
});
