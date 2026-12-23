import assert from "node:assert/strict";
import { test } from "node:test";
import {
  EMPTY_QUEUE,
  queuePersistence,
  queueSongsWrite,
  queueWrite,
  reduceQueue,
  savedQueueState,
  type QueueEntry,
  type SavedQueueSongs,
} from "./index.ts";

const state = reduceQueue(EMPTY_QUEUE, {
  type: "play",
  trackIds: ["1", "2", "3"],
  context: { kind: "songs", id: null },
}).state;

test("moving to another entry writes only the index", () => {
  assert.deepEqual(
    queuePersistence(
      { state, positionMs: 0 },
      {
        state: reduceQueue(state, { type: "next" }).state,
        positionMs: 0,
      },
    ),
    { entries: false, index: true, position: false, metadata: false },
  );
});

test("position progress writes only the position", () => {
  assert.deepEqual(queuePersistence({ state, positionMs: 0 }, { state, positionMs: 1234 }), {
    entries: false,
    index: false,
    position: true,
    metadata: false,
  });
});

test("a new queue writes every part", () => {
  assert.deepEqual(queuePersistence(null, { state, positionMs: 0 }), {
    entries: true,
    index: true,
    position: true,
    metadata: true,
  });
});

test("an unchanged queue writes nothing, even with a new state wrapper", () => {
  assert.deepEqual(
    queuePersistence({ state, positionMs: 500 }, { state: { ...state }, positionMs: 500 }),
    { entries: false, index: false, position: false, metadata: false },
  );
});

for (const [name, command] of [
  ["entry addition", { type: "addToQueue", trackIds: ["4"] }],
  ["shuffle", { type: "setShuffle", on: true }],
  [
    "reorder",
    {
      type: "move",
      key: state.entries[2]!.key,
      after: state.entries[0]!.key,
      before: state.entries[1]!.key,
    },
  ],
] as const) {
  test(`${name} writes the changed entries`, () => {
    const next = reduceQueue(state, command).state;
    assert.equal(
      queuePersistence({ state, positionMs: 0 }, { state: next, positionMs: 0 }).entries,
      true,
    );
  });
}

test("repeat changes save metadata without writing entries", () => {
  assert.deepEqual(
    queuePersistence(
      { state, positionMs: 0 },
      {
        state: reduceQueue(state, { type: "setRepeat", mode: "all" }).state,
        positionMs: 0,
      },
    ),
    { entries: false, index: false, position: false, metadata: true },
  );
});

test("a changed entries reference is written even when its values match", () => {
  assert.equal(
    queuePersistence(
      { state, positionMs: 0 },
      {
        state: { ...state, entries: [...state.entries] },
        positionMs: 0,
      },
    ).entries,
    true,
  );
});

test("a skip serialises nothing: its write never visits the entries", () => {
  const entries = new Proxy(state.entries, {
    get() {
      throw new Error("a skip visited entries");
    },
  });
  const previous = { state: { ...state, entries }, positionMs: 83000 };
  const next = { state: { ...state, entries, index: 1 }, positionMs: 0 };
  assert.deepEqual(queueWrite(previous, next), { index: 1, positionMs: 0 });
});

test("an unchanged queue has nothing to write", () => {
  assert.deepEqual(
    queueWrite({ state, positionMs: 500 }, { state: { ...state }, positionMs: 500.2 }),
    {},
  );
});

test("a new queue writes the whole state with its parts", () => {
  const write = queueWrite(null, { state, positionMs: 1234.6 });
  assert.deepEqual(JSON.parse(write.queue!), state);
  assert.deepEqual(JSON.parse(write.metadata!), {
    context: state.context,
    shuffle: state.shuffle,
    repeat: state.repeat,
    nextKey: state.nextKey,
  });
  assert.equal(write.index, state.index);
  assert.equal(write.positionMs, 1235);
});

test("the saved parts read back as the latest queue", () => {
  const first = queueWrite(null, { state, positionMs: 0 });
  const skipped = reduceQueue(state, { type: "next" }).state;
  const repeated = reduceQueue(skipped, { type: "setRepeat", mode: "one" }).state;
  const later = queueWrite({ state: skipped, positionMs: 0 }, { state: repeated, positionMs: 0 });
  assert.equal(later.queue, undefined);
  assert.deepEqual(
    savedQueueState({ queue: first.queue!, metadata: later.metadata!, index: 1 }),
    repeated,
  );
});

test("a queue saved whole by an earlier Wave reads back as it was", () => {
  assert.deepEqual(
    savedQueueState({ queue: JSON.stringify(state), metadata: null, index: null }),
    state,
  );
});

test("an index past the saved entries falls back to the entries' own index", () => {
  assert.deepEqual(
    savedQueueState({ queue: JSON.stringify(state), metadata: null, index: 9 }),
    state,
  );
});

test("unreadable saved parts read as no queue", () => {
  assert.equal(savedQueueState({ queue: "{", metadata: null, index: null }), null);
  assert.equal(savedQueueState({ queue: "[]", metadata: null, index: 0 }), null);
});

test("what Undo of a removal keeps isn't saved with the queue", () => {
  const removed = reduceQueue(state, {
    type: "removeEntries",
    keys: [state.entries[2]!.key],
  }).state;
  assert.equal(removed.removed?.length, 1);
  const { queue } = queueWrite({ state, positionMs: 0 }, { state: removed, positionMs: 0 });
  assert.equal("removed" in (JSON.parse(queue!) as object), false);
  const { removed: _removed, ...kept } = removed;
  assert.deepEqual(savedQueueState({ queue: queue!, metadata: null, index: null }), kept);
});

interface Details {
  readonly title: string;
}
const NOTHING_SAVED: SavedQueueSongs<Details> = { songs: new Map(), queued: null };
const queued = (...trackIds: string[]): QueueEntry[] =>
  trackIds.map((trackId, index) => ({ key: String(index + 1), trackId, contextIndex: null }));

test("songs added to a long queue write their own details alone", () => {
  const known = new Map(
    Array.from({ length: 520 }, (_, index) => [`yt:${index}`, { title: `Song ${index}` }]),
  );
  const ids = [...known.keys()];
  const first = queueSongsWrite(NOTHING_SAVED, queued("7", ...ids.slice(0, 500)), known);
  assert.equal(first.changed.length, 500);
  const added = queueSongsWrite(first.saved, queued("7", ...ids), known);
  assert.deepEqual(
    added.changed.map(([trackId]) => trackId),
    ids.slice(500),
  );
  assert.deepEqual(added.gone, []);
  // A cover cached later makes new details of one song.
  known.set("yt:3", { title: "Song 3, with its cover" });
  assert.deepEqual(queueSongsWrite(added.saved, queued(...ids), known).changed, [
    ["yt:3", { title: "Song 3, with its cover" }],
  ]);
});

test("a song that left stays saved until the queue is saved once more", () => {
  const known = new Map([
    ["yt:a", { title: "A" }],
    ["yt:b", { title: "B" }],
  ]);
  const both = queueSongsWrite(NOTHING_SAVED, queued("yt:a", "yt:b"), known);
  const without = queueSongsWrite(both.saved, queued("yt:b"), known);
  assert.deepEqual([without.changed, without.gone], [[], []]);
  const later = queueSongsWrite(without.saved, queued("yt:b"), known);
  assert.deepEqual([later.changed, later.gone], [[], ["yt:a"]]);
  // Back after it was dropped, it's written again.
  assert.deepEqual(queueSongsWrite(later.saved, queued("yt:a"), known).changed, [
    ["yt:a", { title: "A" }],
  ]);
});

test("an entry whose details aren't known keeps what's saved of it", () => {
  const saved = { songs: new Map([["yt:a", undefined]]), queued: new Set<string>() };
  const write = queueSongsWrite(saved, queued("yt:a"), new Map());
  assert.deepEqual([write.changed, write.gone], [[], []]);
});

test("the saved details are always the ones a whole save would write", () => {
  let seed = 2704;
  const random = (below: number) => {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) & 0x7fff_ffff;
    return (seed >> 8) % below;
  };
  /** The rule before #2704: every queued song's details, written whole. */
  const whole = (entries: readonly QueueEntry[], known: ReadonlyMap<string, Details>) => {
    const kept = new Map<string, Details>();
    for (const { trackId } of entries) {
      const details = trackId.startsWith("yt:") ? known.get(trackId) : undefined;
      if (details !== undefined) kept.set(trackId, details);
    }
    return kept;
  };
  for (let run = 0; run < 40; run++) {
    const known = new Map<string, Details>();
    const rows = new Map<string, Details>();
    let saved = NOTHING_SAVED;
    let before = new Map<string, Details>();
    let ids: string[] = [];
    for (let step = 0; step < 30; step++) {
      const id = random(4) === 0 ? String(random(9)) : `yt:${random(12)}`;
      if (random(3) === 0) ids = ids.filter((_, index) => index !== random(ids.length + 1));
      else ids = random(8) === 0 ? [id] : [...ids, id];
      if (id.startsWith("yt:") && random(5) > 0) known.set(id, { title: `${id} ${step}` });
      const entries = queued(...ids);
      const write = queueSongsWrite(saved, entries, known);
      for (const [trackId, details] of write.changed) rows.set(trackId, details);
      for (const trackId of write.gone) rows.delete(trackId);
      saved = write.saved;
      const now = whole(entries, known);
      for (const [trackId, details] of now) assert.equal(rows.get(trackId), details);
      // The queue before it is whole too, for a player that still holds that one.
      for (const trackId of before.keys()) assert.ok(rows.has(trackId));
      for (const trackId of rows.keys()) assert.ok(now.has(trackId) || before.has(trackId));
      before = now;
    }
  }
});
