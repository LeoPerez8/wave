/**
 * The queue as it is saved from what really asks for it (#2704): a change settling, Wave leaving
 * the screen, Android Auto in the background, Install Now's reload and a kill. The real queue,
 * player service, persistence and song details, over a real database and a fake player. A process
 * is those modules loaded afresh over what the last one left.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { savedQueueState, type QueueWrite } from "@wave/core";
import {
  loadPlayback,
  loadQueueSongs,
  savePlayback,
  type QueueSongRows,
} from "@wave/client/db/playback";
import { closeTestDatabase, openTestDatabase } from "@wave/client/testing";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";

import type { NativeSyncStep } from "../native/wavePlayer.ts";
import { queueStubs } from "../perf/queueStubs.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import type { QueueTrack } from "./queueTracks.ts";

const EARLIER_KEY = "playback.ytTracks";

let db: Awaited<ReturnType<typeof openTestDatabase>>;
const store = {
  songsByIds: () => Effect.succeed([]),
  loadPlayback: Effect.try(() => {
    if (phone.loadFails) throw new Error("database is locked");
    return loadPlayback(db);
  }),
  saveQueue: (write: QueueWrite, songs?: QueueSongRows) =>
    Effect.try(() => savePlayback(db, write, 1, songs)),
  savedQueueSongs: Effect.sync(() => loadQueueSongs(db)),
  savePosition: (positionMs: number) => Effect.try(() => savePlayback(db, { positionMs }, 1)),
  libraryGains: Effect.succeed([]),
  songLoudness: () => Effect.succeed(new Map()),
  albumLoudness: () => Effect.succeed(null),
  songsToMeasure: () => Effect.succeed([]),
};

/** What outlives a process, and what the fakes heard. */
const phone = {
  LibraryStore: Context.Reference("queueSaves/LibraryStore", { defaultValue: () => store }),
  kv: new Map<string, string>(),
  /** How often the copy for earlier versions was written. */
  copies: 0,
  appState: "active",
  listeners: new Set<(state: string) => void>(),
  undo: null as (() => void) | null,
  /** The queue writes the player was given, and whether it refuses them. */
  playerWrites: [] as { queue: string | null; index: number | null }[],
  playerFails: false,
  /** While set, the player's answer to a write waits for it. */
  playerHolds: null as Promise<void> | null,
  loadFails: false,
  /** Play is tapped the moment the player holds a song. */
  playsOnceLoaded: false,
  /** The song and place the player first sounded at, in this process. */
  heard: null as { key: string | undefined; positionMs: number } | null,
  wavePlayer: null as unknown,
};
phone.wavePlayer = new Proxy(
  {
    addListener: () => ({ remove() {} }),
    getState: async () => null,
    getItemIds: async () => ({ keys: [], currentKey: null }),
    savedQueue: async () => null,
    savedQueueSource: () => null,
    takeResumed: () => false,
    applySync: async (steps: readonly NativeSyncStep[]) => {
      const step = steps.find(({ type }) => type === "replace");
      if (step === undefined) return null;
      const key = step.keys?.[step.index ?? 0];
      if (phone.playsOnceLoaded) phone.heard ??= { key, positionMs: step.positionMs ?? 0 };
      return key;
    },
    saveQueue: async (queue: string | null, _metadata: string | null, index: number | null) => {
      const fails = phone.playerFails;
      if (!fails) phone.playerWrites.push({ queue, index });
      await phone.playerHolds;
      if (fails) throw new Error("no room");
    },
  },
  { get: (target, key) => Reflect.get(target, key) ?? (async () => null) },
);
(globalThis as Record<string, unknown>)["__queueSaves"] = phone;

type Modules = [
  typeof import("./Queue.ts"),
  typeof import("./Player.ts"),
  typeof import("./PlaybackPersistence.ts"),
  typeof import("./reloadResume.ts"),
];

let processes = 0;
const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn++) await setImmediate();
};

/** The last process ended with no warning: nothing of it runs again. */
const kill = (): void => {
  mock.timers.reset();
  phone.listeners.clear();
  phone.undo = null;
};

/** Wave's process starts, on screen unless it's [headless] (Android Auto). */
const startProcess = async ({ headless = false } = {}) => {
  kill();
  mock.timers.enable({ apis: ["setTimeout"] });
  phone.appState = headless ? "background" : "active";
  const life = processes++;
  const own = (name: string) => new URL(`${name}.ts?life=${life}`, import.meta.url).href;
  const [queue, player, persistence, reload] = await loadWithStubs<Modules>(
    [own("Queue"), own("Player"), own("PlaybackPersistence"), own("reloadResume")],
    {
      ...queueStubs,
      ...Object.fromEntries(
        ["Queue", "Player", "reloadResume", "queueTracks", "savedYtTracks"].map((name) => [
          `./${name}`,
          own(name),
        ]),
      ),
      "@/native/wavePlayer": stubModule(
        `export const WavePlayer = globalThis.__queueSaves.wavePlayer;`,
      ),
      "@/library/LibraryStore": stubModule(
        `export const LibraryStore = globalThis.__queueSaves.LibraryStore;`,
      ),
      "@/localisation/localisation": stubModule(`
        import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
        export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });`),
      "@/overlay/toast": stubModule(`
        export const currentToast = { get: () => null };
        export const dismissToast = () => {};
        export const showToast = async (_text, action) => {
          if (action !== undefined) globalThis.__queueSaves.undo = action.run;
        };`),
      "expo-sqlite/kv-store": stubModule(`
        const phone = globalThis.__queueSaves;
        export const Storage = {
          getItemSync: (key) => phone.kv.get(key) ?? null,
          setItemSync: (key, value) => {
            if (key === ${JSON.stringify(EARLIER_KEY)}) phone.copies++;
            phone.kv.set(key, value);
          },
          removeItemSync: (key) => void phone.kv.delete(key),
        };`),
      "react-native": stubModule(`
        const phone = globalThis.__queueSaves;
        export const AppState = {
          get currentState() { return phone.appState; },
          addEventListener: (_event, listener) => {
            phone.listeners.add(listener);
            return { remove: () => phone.listeners.delete(listener) };
          },
        };`),
    },
  );
  const layer = persistence.layer.pipe(
    Layer.provideMerge(queue.layer.pipe(Layer.provideMerge(player.layer))),
  );
  const runtime = ManagedRuntime.make(layer as unknown as Layer.Layer<unknown>);
  await runtime.runPromise(Effect.void);
  await persistence.savedQueueSettled;
  await settled();
  const run = async (effect: unknown): Promise<void> => {
    await runtime.runPromise(effect as Effect.Effect<void>);
    await settled();
  };
  const command = (names: readonly string[]) =>
    ({
      type: "play",
      trackIds: names.map((name) => `yt:${name}`),
      startIndex: 0,
      context: { kind: "songs", id: null },
    }) as const;
  return {
    play: (...names: string[]) =>
      run(queue.Queue.use((service) => service.dispatch(command(names), names.map(song)))),
    /** Android Auto starts the songs: the session sets the player's items itself. */
    playFromAuto: (...names: string[]) =>
      run(queue.Queue.use((service) => service.handOver(command(names), names.map(song)))),
    skip: () => run(queue.Queue.use((service) => service.dispatch({ type: "next" }))),
    undo: async () => {
      assert.ok(phone.undo, "an Undo is offered");
      phone.undo();
      await settled();
    },
    /** The queue has been quiet long enough to be saved. */
    settle: async () => {
      mock.timers.tick(500);
      await settled();
    },
    /** The reload Install Now asks for, up to where the process is replaced. */
    reload: () => reload.prepareReload({ playing: true, now: 1 }),
    /** Where the player is told to start the playing song when it next loads it. */
    pendingStart: () => queue.queueState.get().pendingStart,
    entries: () => queue.queueState.get().entries.map(({ trackId }) => trackId.slice(3)),
  };
};

/** Android says the app's [state] changed. */
const appIs = async (state: "active" | "background"): Promise<void> => {
  phone.appState = state;
  for (const listener of phone.listeners) listener(state);
  await settled();
};
const leave = () => appIs("background");

const song = (name: string): QueueTrack => ({
  id: `yt:${name}`,
  path: `yt:${name}`,
  title: `Song ${name}`,
  artist: "Someone",
  album: null,
  artworkPath: null,
  thumbPath: null,
});

const library = () => {
  const { entries, index } = savedQueueState(loadPlayback(db)!.parts)!;
  return { songs: entries.map(({ trackId }) => trackId.slice(3)), index };
};
/** The songs of the saved queue the version before #2704 would restore: those it finds details of. */
const rolledBack = (): readonly string[] => {
  const copy = JSON.parse(phone.kv.get(EARLIER_KEY) ?? "[]") as readonly QueueTrack[];
  const known = new Set(copy.map(({ id }) => id.slice(3)));
  return library().songs.filter((name) => known.has(name));
};

beforeEach(async () => {
  db = await openTestDatabase();
  phone.kv.clear();
  phone.copies = 0;
  phone.playerWrites = [];
  phone.playerFails = false;
  phone.playerHolds = null;
  phone.loadFails = false;
  phone.playsOnceLoaded = false;
  phone.heard = null;
});
afterEach(() => {
  kill();
  closeTestDatabase(db);
});

test("rolled back after an Undo, the queue it brought back is whole", async () => {
  const wave = await startProcess();
  await wave.play("a");
  await leave();
  await appIs("active");
  await wave.play("b");
  await leave();
  assert.deepEqual(rolledBack(), ["b"]);
  await appIs("active");
  await wave.undo();
  await leave();
  assert.deepEqual(library().songs, ["a"]);
  assert.deepEqual(rolledBack(), ["a"]);
});

test("rolled back after a kill in the background, the queue Android Auto started is whole", async () => {
  const wave = await startProcess();
  await wave.play("a");
  await leave();
  const auto = await startProcess({ headless: true });
  await auto.playFromAuto("b", "c");
  await auto.settle();
  kill();
  assert.deepEqual(library().songs, ["b", "c"]);
  assert.deepEqual(rolledBack(), ["b", "c"]);
});

test("rolled back after Install Now's reload, the queue is whole", async () => {
  const wave = await startProcess();
  await wave.play("a", "b");
  await wave.reload();
  kill();
  assert.deepEqual(rolledBack(), ["a", "b"]);
});

test("a kill on screen leaves the copy behind until Wave next leaves, with nothing saved between", async () => {
  const wave = await startProcess();
  await wave.play("a");
  await leave();
  await appIs("active");
  await wave.play("b", "c");
  await wave.settle();
  kill();
  assert.deepEqual(rolledBack(), []);
  const next = await startProcess();
  assert.deepEqual(next.entries(), ["b", "c"]);
  await leave();
  assert.deepEqual(rolledBack(), ["b", "c"]);
});

test("on screen no save writes the copy, and leaving again with the same songs doesn't either", async () => {
  const wave = await startProcess();
  await wave.play("a", "b");
  await wave.settle();
  await wave.play("c", "d");
  await wave.settle();
  assert.equal(phone.copies, 0);
  await leave();
  assert.equal(phone.copies, 1);
  // Skips in the background, and coming and going.
  await wave.skip();
  await wave.settle();
  await appIs("active");
  await leave();
  assert.equal(phone.copies, 1);
});

test("a queue the library couldn't save goes whole with the next change", async () => {
  const wave = await startProcess();
  await wave.play("a", "b", "c");
  await wave.settle();
  db.run(
    "CREATE TRIGGER full BEFORE INSERT ON queue_songs BEGIN SELECT RAISE(ABORT, 'full'); END" as never,
  );
  await wave.play("d", "e", "f");
  await wave.settle();
  assert.deepEqual(library(), { songs: ["a", "b", "c"], index: 0 });
  db.run("DROP TRIGGER full" as never);
  await wave.skip();
  await wave.settle();
  assert.deepEqual(library(), { songs: ["d", "e", "f"], index: 1 });
  // Saved, the next skip writes its place alone.
  await wave.skip();
  await wave.settle();
  assert.deepEqual(phone.playerWrites.at(-1), { queue: null, index: 2 });
});

test("a queue the player couldn't keep goes whole with the next change", async () => {
  const wave = await startProcess();
  await wave.play("a", "b");
  await wave.settle();
  phone.playerFails = true;
  await wave.play("c", "d");
  await wave.settle();
  phone.playerFails = false;
  await wave.skip();
  await wave.settle();
  const { queue, index } = phone.playerWrites.at(-1)!;
  assert.deepEqual(
    savedQueueState({ queue: queue!, metadata: null, index })?.entries.map((e) => e.trackId),
    ["yt:c", "yt:d"],
  );
  assert.equal(index, 1);
});

test("a change taken back while the player still saves it is saved too", async () => {
  const wave = await startProcess();
  await wave.play("a", "b");
  await wave.settle();
  const held = Promise.withResolvers<void>();
  phone.playerHolds = held.promise;
  await wave.play("c", "d");
  await wave.settle();
  await wave.undo();
  await wave.settle();
  held.resolve();
  await settled();
  assert.deepEqual(library().songs, ["a", "b"]);
  assert.match(phone.playerWrites.at(-1)!.queue ?? "", /"yt:a"/);
});

test("a save that fails after a newer one was sent has the next write the queue whole", async () => {
  const wave = await startProcess();
  await wave.play("a", "b", "c");
  await wave.settle();
  const held = Promise.withResolvers<void>();
  phone.playerHolds = held.promise;
  phone.playerFails = true;
  await wave.play("d", "e", "f");
  await wave.settle();
  phone.playerFails = false;
  phone.playerHolds = null;
  await wave.skip();
  await wave.settle();
  held.resolve();
  await settled();
  await wave.skip();
  await wave.settle();
  const { queue, index } = phone.playerWrites.at(-1)!;
  assert.match(queue ?? "", /"yt:d"/);
  assert.equal(index, 2);
});

test("a save that failed is made again as Wave leaves, once", async () => {
  const wave = await startProcess();
  await wave.play("a", "b");
  await wave.settle();
  db.run(
    "CREATE TRIGGER full BEFORE INSERT ON queue_songs BEGIN SELECT RAISE(ABORT, 'full'); END" as never,
  );
  await wave.play("c", "d");
  await wave.settle();
  db.run("DROP TRIGGER full" as never);
  await leave();
  assert.deepEqual(library().songs, ["c", "d"]);
  assert.deepEqual(rolledBack(), ["c", "d"]);
  const writes = phone.playerWrites.length;
  await appIs("active");
  await leave();
  assert.equal(phone.playerWrites.length, writes);
});

test("leaving before anything was saved keeps the stored queue", async () => {
  const wave = await startProcess();
  await wave.play("a", "b");
  await wave.settle();
  phone.loadFails = true;
  const next = await startProcess();
  assert.deepEqual(next.entries(), []);
  await leave();
  assert.deepEqual(library().songs, ["a", "b"]);
});

test("Play the moment the saved song is loaded goes on from its place (#2756)", async () => {
  const wave = await startProcess();
  await wave.play("a", "b");
  await wave.skip();
  await wave.settle();
  savePlayback(db, { positionMs: 61_000 }, 1);
  phone.playsOnceLoaded = true;
  const next = await startProcess();
  assert.equal(phone.heard?.positionMs, 61_000);
  // The place was used: nothing takes the song back to it later.
  assert.equal(next.pendingStart(), undefined);
});

test("a song played after the restore starts at its start, the saved one too (#2756)", async () => {
  const wave = await startProcess();
  await wave.play("a", "b");
  await wave.settle();
  savePlayback(db, { positionMs: 61_000 }, 1);
  const next = await startProcess();
  phone.playsOnceLoaded = true;
  await next.play("a", "c");
  assert.equal(phone.heard?.positionMs, 0);
});
