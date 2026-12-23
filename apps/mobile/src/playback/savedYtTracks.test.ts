/**
 * The details of the queue's YT Music songs, saved with it (#2704): over a real database, with
 * Wave killed between any two of a save's writes, updated from the version before and rolled
 * back to it. A process is a fresh load of the module over what the last one left.
 */
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import {
  EMPTY_QUEUE,
  queueWrite,
  reduceQueue,
  savedQueueState,
  type QueueCommand,
  type QueueState,
} from "@wave/core";
import {
  loadPlayback,
  loadQueueSongs,
  savePlayback,
  type QueueSongRows,
} from "@wave/client/db/playback";
import { openTestDatabase, traceQueries } from "@wave/client/testing";
import * as Effect from "effect/Effect";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import type { QueueTrack } from "./queueTracks.ts";

const EARLIER_KEY = "playback.ytTracks";
const kv = new Map<string, string>();
(globalThis as Record<string, unknown>)["__savedYtTracks"] = kv;

let db: Awaited<ReturnType<typeof openTestDatabase>>;
type Write = Parameters<typeof savePlayback>[1];
const store = {
  saveQueue: (write: Write, songs?: QueueSongRows) =>
    Effect.sync(() => savePlayback(db, write, 1, songs)),
  savedQueueSongs: Effect.sync(() => loadQueueSongs(db)),
};

let processes = 0;
/** Wave started again: nothing in memory. */
const startProcess = async () => {
  const [module, tracks] = await loadWithStubs<
    [typeof import("./savedYtTracks.ts"), typeof import("./queueTracks.ts")]
  >(
    [
      new URL(`savedYtTracks.ts?process=${processes++}`, import.meta.url).href,
      new URL("queueTracks.ts", import.meta.url).href,
    ],
    {
      "@/library/syncLibraryReads": stubModule(
        `export const withSyncLibraryReads = (effect) => effect;`,
      ),
      "expo-sqlite/kv-store": stubModule(`
        const kv = globalThis.__savedYtTracks;
        export const Storage = {
          getItemSync: (key) => kv.get(key) ?? null,
          setItemSync: (key, value) => void kv.set(key, value),
        };`),
    },
  );
  tracks.queueTracks.set(new Map());
  return {
    learn: (...songs: QueueTrack[]) => tracks.learnQueueTracks(songs),
    save: (before: QueueState | null, state: QueueState) =>
      Effect.runSync(
        module.saveQueueWithTracks(
          queueWrite(before === null ? null : { state: before, positionMs: 0 }, {
            state,
            positionMs: 0,
          }),
          state.entries,
          store,
        ),
      ),
    read: (state: QueueState) =>
      module.savedYtQueueTracks(
        state.entries.map(({ trackId }) => trackId),
        store,
      ),
    leave: () => module.copyForEarlierVersions(store),
  };
};

const song = (name: string, title = `Song ${name}`): QueueTrack => ({
  id: `yt:${name}`,
  path: `yt:${name}`,
  title,
  artist: "Someone",
  album: null,
  artworkPath: null,
  thumbPath: null,
});
const play = (...names: string[]): QueueState => run(EMPTY_QUEUE, "play", names);
const run = (state: QueueState, type: "play" | "addToQueue", names: string[]): QueueState => {
  const trackIds = names.map((name) => `yt:${name}`);
  const command: QueueCommand =
    type === "play" ? { type, trackIds, context: { kind: "songs", id: null } } : { type, trackIds };
  return reduceQueue(state, command).state;
};
const names = (tracks: readonly QueueTrack[]) => tracks.map(({ id }) => id.slice(3)).toSorted();
const libraryQueue = () => savedQueueState(loadPlayback(db)!.parts)!;

beforeEach(async () => {
  kv.clear();
  db = await openTestDatabase();
});

test("adding songs to a long queue writes only theirs", async () => {
  const wave = await startProcess();
  const long = Array.from({ length: 500 }, (_, index) => `long-${index}`);
  const added = Array.from({ length: 20 }, (_, index) => `added-${index}`);
  wave.learn(...[...long, ...added].map((name) => song(name)));
  const before = play(...long);
  wave.save(null, before);
  const changes = () => db.get<{ n: number }>("SELECT total_changes() AS n" as never)!.n;
  const start = changes();
  const after = run(before, "addToQueue", added);
  const { queries } = traceQueries(db, () => wave.save(before, after));
  // The 20 songs and the queue's own row.
  assert.equal(changes() - start, 21);
  assert.equal(queries.filter(({ sql }) => sql.includes("queue_songs")).length, 1);
  assert.equal(names(wave.read(after)).length, 520);
});

test("a queue read back and saved again writes no song a second time", async () => {
  const first = await startProcess();
  first.learn(song("a"), song("b"));
  const state = play("a", "b");
  first.save(null, state);
  const next = await startProcess();
  next.learn(...next.read(state));
  const { queries } = traceQueries(db, () => next.save(null, state));
  assert.deepEqual(
    queries.filter(({ sql }) => sql.includes("queue_songs")),
    [],
  );
});

test("killed between any two writes, the library's queue and the player's both have their songs", async () => {
  const before = play("a", "b");
  const after = play("c", "d");
  // A save writes the library, then the player's copy, then earlier versions' as Wave leaves.
  for (const written of [0, 1, 2, 3]) {
    kv.clear();
    db = await openTestDatabase();
    const wave = await startProcess();
    wave.learn(...["a", "b", "c", "d"].map((name) => song(name)));
    wave.save(null, before);
    let player = before;
    if (written >= 1) wave.save(before, after);
    if (written >= 2) player = after;
    if (written >= 3) wave.leave();

    const next = await startProcess();
    const shown = libraryQueue();
    assert.deepEqual(
      shown.entries.map(({ trackId }) => trackId),
      (written >= 1 ? after : before).entries.map(({ trackId }) => trackId),
    );
    for (const queue of [shown, player])
      assert.equal(next.read(queue).length, queue.entries.length, `${written} written`);
  }
});

test("a save that fails leaves its songs to the next one", async () => {
  const wave = await startProcess();
  wave.learn(song("a"));
  const state = play("a");
  db.run(
    "CREATE TRIGGER full BEFORE INSERT ON queue_songs BEGIN SELECT RAISE(ABORT, 'full'); END" as never,
  );
  assert.throws(() => wave.save(null, state));
  db.run("DROP TRIGGER full" as never);
  wave.save(null, state);
  assert.deepEqual(names((await startProcess()).read(state)), ["a"]);
});

test("a queue the version before saved comes back whole, and stays so once saved again", async () => {
  const state = play("a", "b");
  savePlayback(db, queueWrite(null, { state, positionMs: 0 }), 1);
  kv.set(EARLIER_KEY, JSON.stringify([song("a"), song("b"), { broken: true }]));
  const wave = await startProcess();
  // Leaving before anything was saved keeps what that version left.
  wave.leave();
  const restored = wave.read(libraryQueue());
  assert.deepEqual(names(restored), ["a", "b"]);
  wave.learn(...restored);
  wave.save(null, state);
  kv.clear();
  assert.deepEqual(names((await startProcess()).read(state)), ["a", "b"]);
});

/** What the version before #2704 reads of the queue's songs. */
const earlierVersionReads = () =>
  names(JSON.parse(kv.get(EARLIER_KEY) ?? "[]") as readonly QueueTrack[]);

test("an update rolled back finds the queue's songs, and coming back again finds that version's", async () => {
  const wave = await startProcess();
  wave.learn(song("a"), song("b"));
  const state = play("a", "b");
  wave.save(null, state);
  wave.leave();
  assert.deepEqual(earlierVersionReads(), ["a", "b"]);

  // Rolled back, it saves another queue its own way; then the update comes again.
  const theirs = play("b", "x");
  savePlayback(db, queueWrite(null, { state: theirs, positionMs: 0 }), 1);
  kv.set(EARLIER_KEY, JSON.stringify([song("b"), song("x")]));
  assert.deepEqual(names((await startProcess()).read(libraryQueue())), ["b", "x"]);
});

test("a kill before Wave left the screen is made up for the next time it does", async () => {
  const wave = await startProcess();
  wave.learn(song("a"));
  const state = play("a");
  wave.save(null, state);
  const next = await startProcess();
  next.learn(...next.read(state));
  next.save(null, state);
  next.leave();
  assert.deepEqual(earlierVersionReads(), ["a"]);
});

test("unreadable details leave the rest of the queue's", async () => {
  const wave = await startProcess();
  wave.learn(song("a"), song("b"));
  const state = play("a", "b");
  wave.save(null, state);
  db.run(`UPDATE queue_songs SET details = '{broken' WHERE track_id = 'yt:a'` as never);
  kv.set(EARLIER_KEY, "{not json");
  assert.deepEqual(names((await startProcess()).read(state)), ["b"]);
});
