/**
 * The play of a song the player was already on before the queue was picked back up from it: Wave's
 * process had died and the player resumed the queue itself, or JS restarted mid-song (#2643). The
 * real queue and play history, over a fake player and Library.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import {
  EMPTY_QUEUE,
  reduceQueue,
  type PlayEvent,
  type QueueState,
  type YtAlbumSong,
} from "@wave/core";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";

import type { ItemTransitionEvent, NativePlayerState } from "../native/wavePlayer.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

/** When Wave's JS first hears from the player. */
const HEARD_AT = 1_000_000;
const DURATION_MS = 200_000;
const album = { kind: "album", id: "1" } as const;

type Row = PlayEvent & { readonly final?: true; readonly song?: YtAlbumSong | undefined };

const listeners = new Map<string, Set<(event: never) => void>>();
/** The player: what it reports, and what it kept of the queue. */
const native = {
  state: null as NativePlayerState | null,
  keys: [] as readonly string[],
  saved: null as string | null,
  resumed: false,
  /** Holds the queue's restore back until the test lets it go. */
  gate: Promise.withResolvers<void>(),
};
let rows: Row[] = [];
/** The play on record as Wave's JS starts. */
let onRecord: PlayEvent | null = null;

const store = {
  songsByIds: () => Effect.succeed([]),
  loadPlayback: Effect.succeed(null),
  saveQueue: () => Effect.void,
  savePosition: () => Effect.void,
  latestPlay: Effect.sync(() => (onRecord === null ? null : { id: 0, play: onRecord })),
  recordPlay: (play: PlayEvent, _overlapping: boolean, song?: YtAlbumSong) =>
    Effect.sync(() => rows.push({ ...play, ...(song ? { song } : {}) }) - 1),
  updatePlay: (id: number, play: PlayEvent) =>
    Effect.sync(() => void (rows[id] = { ...rows[id], ...play })),
  endPlay: (id: number, play: PlayEvent) =>
    Effect.sync(() => void (rows[id] = { ...rows[id], ...play, final: true })),
  libraryGains: Effect.succeed([]),
  songLoudness: () => Effect.succeed(new Map()),
  albumLoudness: () => Effect.succeed(null),
  songsToMeasure: () => Effect.succeed([]),
};

const wavePlayer = {
  addListener: (name: string, listener: (event: never) => void) => {
    const own = listeners.get(name) ?? new Set();
    listeners.set(name, own.add(listener));
    return { remove: () => own.delete(listener) };
  },
  getState: async () => native.state,
  getItemIds: async () => {
    await native.gate.promise;
    return { keys: native.keys, currentKey: native.state?.item?.id ?? null };
  },
  savedQueue: async () =>
    native.saved === null ? null : { queue: native.saved, metadata: null, index: null },
  savedQueueSource: () => "phone",
  takeResumed: () => native.resumed,
};

const savedYtTracks: unknown[] = [];
const LibraryStore = Context.Reference("playHistoryResume/LibraryStore", {
  defaultValue: () => store,
});
(globalThis as Record<string, unknown>)["__playHistoryResume"] = {
  LibraryStore,
  wavePlayer: new Proxy(wavePlayer, {
    get: (target, key) => Reflect.get(target, key) ?? (async () => null),
  }),
  savedYtTracks,
};

const base = new URL(".", import.meta.url);
const [playHistory, queue, player, persistence, tracks] = await loadWithStubs<
  [
    typeof import("./PlayHistory.ts"),
    typeof import("./Queue.ts"),
    typeof import("./Player.ts"),
    typeof import("./PlaybackPersistence.ts"),
    typeof import("./queueTracks.ts"),
  ]
>(
  [
    new URL("PlayHistory.ts", base).href,
    new URL("Queue.ts", base).href,
    new URL("Player.ts", base).href,
    new URL("PlaybackPersistence.ts", base).href,
    new URL("queueTracks.ts", base).href,
  ],
  {
    "@/native/wavePlayer": stubModule(
      `export const WavePlayer = globalThis.__playHistoryResume.wavePlayer;`,
    ),
    "@/native/waveNative": stubModule(`
      export const WaveNative = new Proxy({}, {
        get: (_, key) => key === "addListener" ? () => ({ remove() {} }) : async () => null,
      });`),
    "@/library/LibraryStore": stubModule(
      `export const LibraryStore = globalThis.__playHistoryResume.LibraryStore;`,
    ),
    "@/library/libraryChanges": stubModule(`
      export const onLibraryChange = () => () => {}, onScanFinished = () => () => {};
      export const publishLibraryChange = () => {};`),
    "@/library/goneVideos": stubModule(
      `export const videoGone = () => {}, videoStreamed = () => {};`,
    ),
    "@/library/syncLibraryReads": stubModule(
      `export const withSyncLibraryReads = effect => effect;`,
    ),
    "@/lib/backgroundWork": stubModule(`export const afterFirstSettled = () => () => {};`),
    "@/lib/askForNotifications": stubModule(`export const askForNotifications = () => {};`),
    "@/localisation/localisation": stubModule(
      `export const currentLocalisation = () => ({ language: "en", strings: {} });`,
    ),
    "@/log/appLog": stubModule(`export const appLog = () => {};`),
    "@/overlay/queuedToast": stubModule(`export const showQueuedToast = () => {};`),
    "@/overlay/toast": stubModule(`
      export const currentToast = { get: () => null };
      export const dismissToast = () => {}, showToast = async () => {};`),
    "@/perf/perf": stubModule(`export const perfMark = () => {}, perfCount = () => {};`),
    "@/settings/dontPlayExplicit": stubModule(
      `export const dontPlayExplicit = () => false, onDontPlayExplicit = () => () => {};`,
    ),
    "@/settings/normalizeVolume": stubModule(
      `export const normalizeVolumeOn = () => false, onNormalizeVolume = () => () => {};`,
    ),
    "@/settings/shuffleKind": stubModule(`export const shuffleKind = () => "real";`),
    "@/settings/ytMusic": stubModule(`export const ytMusicEnabled = () => true;`),
    "./notificationStarState": stubModule(
      `export const notificationStarred = { get: () => false, subscribe: () => () => {} };`,
    ),
    "./reloadResume": stubModule(
      `export const onSavePlaceForReload = () => () => {}, takePlayingAtReload = () => null;`,
    ),
    "./magicSessionStore": stubModule(`export const magicSession = { get: () => null };`),
    "./savedYtTracks": stubModule(`
      export const savedYtQueueTracks = () => globalThis.__playHistoryResume.savedYtTracks;
      export const saveYtQueueTracks = () => {};`),
    "react-native": stubModule(
      `export const AppState = { currentState: "active", addEventListener: () => ({ remove() {} }) };`,
    ),
  },
);
const idle = player.playbackState.get();

const layer = Layer.mergeAll(persistence.layer, playHistory.layer).pipe(
  Layer.provideMerge(queue.layer.pipe(Layer.provideMerge(player.layer))),
);

const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn++) await setImmediate();
};
const emit = (name: string, event: unknown): void => {
  for (const listener of listeners.get(name) ?? []) listener(event as never);
};

/** The player reports entry [key], playing unless told otherwise. */
const report = (key: string, change: Partial<NativePlayerState> = {}): void => {
  native.state = {
    status: "ready",
    isPlaying: true,
    playWhenReady: true,
    waitingForConnection: false,
    waitRanOut: false,
    errorCode: null,
    index: native.keys.indexOf(key),
    positionMs: 60_000,
    durationMs: DURATION_MS,
    at: Date.now(),
    item: { id: key, title: key, artist: "", album: null, artworkUri: null },
    ...change,
  };
  emit("onPlaybackState", native.state);
};
const moveTo = (key: string, reason: ItemTransitionEvent["reason"]): void => {
  emit("onItemTransition", { itemId: key, reason });
  report(key, { positionMs: 0 });
};
const pass = (ms: number): void => mock.timers.setTime(Date.now() + ms);

/** The songs [trackIds] of an album, on the first. */
const albumQueue = (trackIds: readonly string[]): QueueState =>
  reduceQueue(EMPTY_QUEUE, { type: "play", trackIds, startIndex: 0, context: album }).state;

let runtime: ManagedRuntime.ManagedRuntime<unknown, unknown> | null = null;

/** Wave's JS starts with the player on the first song of [saved]; its queue isn't back yet. */
const startJs = async (saved: QueueState): Promise<readonly string[]> => {
  native.keys = saved.entries.map((entry) => entry.key);
  native.saved = JSON.stringify(saved);
  runtime = ManagedRuntime.make(layer as unknown as Layer.Layer<unknown>);
  await runtime.runPromise(Effect.void);
  return native.keys;
};
const queueBack = async (): Promise<void> => {
  native.gate.resolve();
  await settled();
  assert.ok(queue.queueState.get().entries.length > 0, "the queue is back");
};

/** Each play as the history has it: song, start (from HEARD_AT), seconds heard, end. */
const history = () =>
  rows.map((row) => [
    row.trackId,
    row.startedAt - HEARD_AT,
    row.listenedMs / 1000,
    row.final ? row.endReason : "going on",
  ]);

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: HEARD_AT });
  rows = [];
  onRecord = null;
  native.state = null;
  native.saved = null;
  native.resumed = false;
  native.gate = Promise.withResolvers<void>();
  queue.queueState.set(EMPTY_QUEUE);
  queue.pickedUpQueue.set(null);
  player.playbackState.set(idle);
  tracks.queueTracks.set(new Map());
});

afterEach(async () => {
  await runtime?.dispose();
  runtime = null;
  mock.timers.reset();
});

test("a song the player resumed has its play once the queue is back, from when it started", async () => {
  native.resumed = true;
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  report(first!, { playingSince: HEARD_AT - 4_000 });
  await settled();
  assert.deepEqual(history(), []);
  pass(1_000);
  await queueBack();
  assert.deepEqual(history(), [["11", -4_000, 5, "going on"]]);
  assert.deepEqual(rows[0]!.context, album);
  pass(129_000);
  moveTo(second!, "auto");
  assert.deepEqual(history(), [
    ["11", -4_000, 134, "completed"],
    ["12", 130_000, 0, "going on"],
  ]);
});

test("a resumed song the player reports only after the queue is back starts when it did too", async () => {
  native.resumed = true;
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  native.state = null;
  await queueBack();
  report(first!, { playingSince: HEARD_AT - 4_000 });
  pass(20_000);
  moveTo(second!, "seek");
  assert.deepEqual(history(), [
    ["11", -4_000, 24, "skipped"],
    ["12", 20_000, 0, "going on"],
  ]);
});

test("a resumed song skipped before the queue is back keeps its play, and so does the next", async () => {
  native.resumed = true;
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  report(first!, { playingSince: HEARD_AT - 4_000 });
  pass(2_000);
  moveTo(second!, "seek");
  pass(1_000);
  await queueBack();
  assert.deepEqual(history(), [
    ["11", -4_000, 6, "skipped"],
    ["12", 2_000, 0, "going on"],
  ]);
});

test("a resumed song that ends before the queue is back is played through", async () => {
  native.resumed = true;
  const [only] = await startJs(albumQueue(["11"]));
  report(only!, { playingSince: HEARD_AT - 4_000 });
  pass(3_000);
  report(only!, { status: "ended", isPlaying: false });
  await queueBack();
  assert.deepEqual(history(), [["11", -4_000, 7, "completed"]]);
});

test("a pause before the queue is back isn't listened to", async () => {
  native.resumed = true;
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  report(first!, { playingSince: HEARD_AT });
  pass(2_000);
  report(first!, { isPlaying: false, playWhenReady: false, playingSince: null });
  pass(5_000);
  report(first!, { playingSince: HEARD_AT + 7_000 });
  await queueBack();
  pass(10_000);
  moveTo(second!, "auto");
  assert.deepEqual(history()[0], ["11", 0, 12, "completed"]);
});

test("a resumed streamed song is recorded with its song", async () => {
  const song: YtAlbumSong = {
    videoId: "aaaaaaaaaaa",
    title: "Invented",
    artists: ["Someone"],
    album: null,
    durationMs: DURATION_MS,
    artworkUrl: null,
    explicit: false,
    albumId: null,
  };
  savedYtTracks.push(tracks.toYtQueueTrack(song, null));
  native.resumed = true;
  const [first] = await startJs(albumQueue(["yt:aaaaaaaaaaa"]));
  report(first!, { playingSince: HEARD_AT });
  await queueBack();
  assert.equal(rows[0]?.song?.title, "Invented");
});

/** Song 11's play as it was on record when Wave's JS went away, a minute in. */
const goingOn: PlayEvent = {
  trackId: "11",
  context: album,
  startedAt: HEARD_AT - 62_000,
  listenedMs: 60_000,
  durationMs: DURATION_MS,
  endReason: "interrupted",
  counted: true,
  source: "phone",
};

test("the play on record goes on when JS restarts mid-song", async () => {
  onRecord = goingOn;
  rows = [goingOn];
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  report(first!, { playingSince: HEARD_AT - 62_000 });
  pass(1_000);
  await queueBack();
  pass(29_000);
  moveTo(second!, "auto");
  assert.deepEqual(history(), [
    ["11", -62_000, 90, "completed"],
    ["12", 30_000, 0, "going on"],
  ]);
});

test("the play on record ends once when its song is skipped before the queue is back", async () => {
  onRecord = goingOn;
  rows = [goingOn];
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  report(first!, { playingSince: HEARD_AT - 62_000 });
  pass(2_000);
  moveTo(second!, "seek");
  await queueBack();
  assert.deepEqual(history(), [
    ["11", -62_000, 62, "skipped"],
    ["12", 2_000, 0, "going on"],
  ]);
});

test("a play started here starts when the player reports it, and has one row", async () => {
  native.gate.resolve();
  runtime = ManagedRuntime.make(layer as unknown as Layer.Layer<unknown>);
  await runtime.runPromise(Effect.void);
  await settled();
  const song = (id: string) => ({
    id,
    path: `/${id}.flac`,
    title: id,
    artist: "Someone",
    album: null,
    artworkPath: null,
    thumbPath: null,
  });
  await runtime.runPromise(
    queue.Queue.use((service) =>
      service.dispatch({ type: "play", trackIds: ["11", "12"], startIndex: 0, context: album }, [
        song("11"),
        song("12"),
      ]),
    ) as Effect.Effect<void>,
  );
  const [first, second] = queue.queueState.get().entries.map((entry) => entry.key);
  report(first!, { playingSince: HEARD_AT - 50 });
  report(first!, { playingSince: HEARD_AT - 50 });
  pass(130_000);
  moveTo(second!, "auto");
  assert.deepEqual(history(), [
    ["11", 0, 130, "completed"],
    ["12", 130_000, 0, "going on"],
  ]);
});

test("a file the player passed over has no play, and the queue follows to the next song", async () => {
  const [first, second, third] = await startJs(albumQueue(["11", "12", "13"]));
  report(first!, { playingSince: HEARD_AT });
  await queueBack();
  pass(130_000);
  // The second song's file won't open: the player moves on from it by itself.
  emit("onItemTransition", { itemId: second, reason: "auto" });
  report(second!, { status: "idle", isPlaying: false, positionMs: 0, durationMs: null });
  await settled();
  moveTo(third!, "error");
  await settled();
  assert.deepEqual(history(), [
    ["11", 0, 130, "completed"],
    ["13", 130_000, 0, "going on"],
  ]);
  assert.equal(queue.queueState.get().index, 2);
});

test("what the player reported of a queue that never came back starts no play in the next", async () => {
  native.resumed = true;
  const saved = albumQueue(["11", "12"]);
  await startJs(saved);
  native.saved = null;
  report(saved.entries[0]!.key, { playingSince: HEARD_AT });
  native.gate.resolve();
  await settled();
  pass(60_000);
  // A new queue counts its entries from the start again, so its keys are the old one's.
  queue.queueState.set(albumQueue(["21", "22"]));
  report(queue.queueState.get().entries[0]!.key);
  assert.deepEqual(history(), [["21", 60_000, 0, "going on"]]);
});
