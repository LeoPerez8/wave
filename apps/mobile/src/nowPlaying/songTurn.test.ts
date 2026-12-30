import assert from "node:assert/strict";
import { test } from "node:test";

import {
  EMPTY_QUEUE,
  reduceQueue,
  type QueueCommand,
  type QueueState,
  type RepeatMode,
} from "@wave/core";

import { firstSongTurn, nextSongTurn } from "./songTurn.ts";

const queue = (keys: string, playing: string, repeat: RepeatMode = "off"): QueueState => ({
  ...EMPTY_QUEUE,
  entries: [...keys].map((key) => ({ key, trackId: key, contextIndex: null })),
  index: keys.indexOf(playing),
  repeat,
});

/** The directions of each change, from the first state on. */
const turns = (...changes: [ReturnType<typeof queue>, string | null][]) => {
  const [first, ...rest] = changes;
  let state = firstSongTurn(...first!);
  return rest.map(([now, item]) => {
    const next = nextSongTurn(state, now, item);
    state = next.state;
    return next.turned;
  });
};

test("a skip turns the bar as the queue moves, not again as the player follows", () => {
  assert.deepEqual(
    turns([queue("abc", "a"), "a"], [queue("abc", "b"), "a"], [queue("abc", "b"), "b"]),
    [1, null],
  );
  assert.deepEqual(
    turns([queue("abc", "b"), "b"], [queue("abc", "a"), "b"], [queue("abc", "a"), "a"]),
    [-1, null],
  );
});

test("a song that ends turns it as the player moves, not again as the queue follows", () => {
  assert.deepEqual(
    turns([queue("abc", "a"), "a"], [queue("abc", "a"), "b"], [queue("abc", "b"), "b"]),
    [1, null],
  );
});

test("a player still catching up with quick skips never turns it back", () => {
  assert.deepEqual(
    turns(
      [queue("abc", "a"), "a"],
      [queue("abc", "b"), "a"],
      [queue("abc", "c"), "a"],
      [queue("abc", "c"), "b"],
      [queue("abc", "c"), "c"],
    ),
    [1, 1, null, null],
  );
});

test("Repeat all goes round forwards from the last song and back from the first", () => {
  assert.deepEqual(turns([queue("abc", "c", "all"), "c"], [queue("abc", "a", "all"), "c"]), [1]);
  assert.deepEqual(turns([queue("abc", "a", "all"), "a"], [queue("abc", "c", "all"), "a"]), [-1]);
});

test("another queue goes forward, and edits or an emptied queue turn nothing", () => {
  assert.deepEqual(turns([queue("abc", "b"), "b"], [queue("xyz", "x"), "b"]), [1]);
  assert.deepEqual(
    turns([queue("abc", "b"), "b"], [queue("bc", "b"), "b"], [queue("", "b"), null]),
    [null, null],
  );
});

test("the playing song going on from another file stays, and a new play of one song doesn't", () => {
  const play = { type: "play", trackIds: ["1"], context: { kind: "songs", id: null } } as const;
  const swaps: [string, string, (becomes: string, was: string) => QueueCommand][] = [
    ["1", "yt:x", (becomes, trackId) => ({ type: "streamPlaying", trackId, becomes })],
    [
      "1",
      "yt:x",
      (becomes, was) => ({ type: "filesStreamed", becomes: new Map([[was, becomes]]) }),
    ],
    // A download taking its stream's place.
    [
      "yt:x",
      "1",
      (becomes, was) => ({ type: "filesStreamed", becomes: new Map([[was, becomes]]) }),
    ],
  ];
  for (const others of [[], ["2", "3"]])
    for (const [was, becomes, swap] of swaps) {
      const before = reduceQueue(EMPTY_QUEUE, { ...play, trackIds: [was, ...others] }).state;
      const after = reduceQueue(before, swap(becomes, was)).state;
      const [old, key] = [before, after].map(({ entries, index }) => entries[index]!.key);
      assert.notEqual(key, old);
      assert.deepEqual(turns([before, old!], [after, old!], [after, key!]), ["stay", null]);
      assert.deepEqual(
        turns([before, old!], [before, null], [before, old!]),
        [null, null],
        "a retry or another quality keeps the entry's key",
      );
    }
  const one = reduceQueue(EMPTY_QUEUE, play).state;
  const again = reduceQueue(one, { ...play, context: { kind: "songs", id: null } }).state;
  assert.deepEqual(turns([one, one.entries[0]!.key], [again, one.entries[0]!.key]), [1]);
});
