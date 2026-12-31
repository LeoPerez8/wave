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
  type QueueWrite,
  type YtAlbumSong,
} from "@wave/core";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as ManagedRuntime from "effect/ManagedRuntime";

import type { ItemTransitionEvent, NativePlayerState } from "../native/wavePlayer.ts";
import { queueStubs } from "../perf/queueStubs.ts";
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
  connected: false,
  /** Holds the queue's restore back until the test lets it go. */
  gate: Promise.withResolvers<void>(),
};
let rows: Row[] = [];
/** The play on record as Wave's JS starts. */
let onRecord: PlayEvent | null = null;

/** The last session's queue as the Library kept it. */
let session: QueueState | null = null;
/** The Library's saved queue as last written. */
let kept: QueueState | null = null;
/** Settings' YT Music switch. */
const ytMusic = { on: true };

const store = {
  songsByIds: (ids: readonly number[]) =>
    Effect.succeed(ids.map((id) => ({ id, title: `${id}`, path: `/${id}.flac` }))),
  loadPlayback: Effect.sync(() =>
    session === null
      ? null
      : { parts: { queue: JSON.stringify(session), metadata: null, index: null }, positionMs: 0 },
  ),
  saveQueue: ({ queue }: QueueWrite) =>
    Effect.sync(() => {
      if (queue !== undefined) kept = JSON.parse(queue) as QueueState;
    }),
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
  getAutoLyrics: async () => ({ on: false, carConnected: native.connected }),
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
  ytMusic,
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
    ...queueStubs,
    "@/native/wavePlayer": stubModule(
      `export const WavePlayer = globalThis.__playHistoryResume.wavePlayer;`,
    ),
    "@/library/LibraryStore": stubModule(
      `export const LibraryStore = globalThis.__playHistoryResume.LibraryStore;`,
    ),
    "@/settings/ytMusic": stubModule(`
      export const ytMusicEnabled = () => globalThis.__playHistoryResume.ytMusic.on;
      export const subscribeYtMusicEnabled = () => () => {};`),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
      export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });`),
    "./openingSong": stubModule(`export const followQueueForOpening = () => () => {};`),
    "./reloadResume": stubModule(
      `export const onSavePlaceForReload = () => () => {}, takePlayingAtReload = () => null;`,
    ),
    "./savedYtTracks": stubModule(`
      export const savedYtQueueTracks = () => globalThis.__playHistoryResume.savedYtTracks;
      export const saveQueueWithTracks = (write, _entries, store) => store.saveQueue(write);
      export const copyForEarlierVersions = () => {};`),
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
/** The player has played its song since [at] without a break. */
const since = (at: number): Partial<NativePlayerState> => ({
  listening: { startedAt: at, listenedMs: 0, playingSince: at },
});
const moveTo = (key: string, reason: ItemTransitionEvent["reason"]): void => {
  emit("onItemTransition", { itemId: key, reason, commandNumber: 0 });
  report(key, { positionMs: 0 });
};
/** The player fades into entry [key], in the fade numbered [fade]. */
const fadeInto = (key: string, fade: number): void => {
  emit("onItemTransition", { itemId: key, reason: "crossfade", commandNumber: 0, fade });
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

const songs = (): readonly string[] => queue.queueState.get().entries.map(({ trackId }) => trackId);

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
  session = null;
  kept = null;
  ytMusic.on = true;
  native.state = null;
  native.keys = [];
  native.saved = null;
  native.resumed = false;
  native.connected = false;
  native.gate = Promise.withResolvers<void>();
  queue.queueState.set(EMPTY_QUEUE);
  queue.queuePickup.set(null);
  player.playbackState.set(idle);
  tracks.queueTracks.set(new Map());
});

afterEach(async () => {
  await runtime?.dispose();
  runtime = null;
  mock.timers.reset();
});

// First in the file: a launch's restore settles once in a process.
test("a queue started by itself at launch waits for the last session's, then replaces it (#2670)", async () => {
  session = albumQueue(["11", "12"]);
  runtime = ManagedRuntime.make(layer as unknown as Layer.Layer<unknown>);
  await runtime.runPromise(Effect.void);
  let before: readonly string[] | null = null;
  const started = persistence.savedQueueSettled.then(() => {
    before = songs();
    const play = { type: "play", trackIds: ["21", "22"], startIndex: 0, context: album } as const;
    return runtime!.runPromise(
      queue.Queue.use((service) => service.dispatch(play)) as Effect.Effect<void>,
    );
  });
  await settled();
  assert.equal(before, null);
  native.gate.resolve();
  await started;
  await settled();
  assert.deepEqual(before, ["11", "12"]);
  assert.deepEqual(songs(), ["21", "22"]);
  session = null;
});

test("a song the player resumed has its play once the queue is back, from when it started", async () => {
  native.resumed = true;
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  report(first!, since(HEARD_AT - 4_000));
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
  report(first!, since(HEARD_AT - 4_000));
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
  report(first!, since(HEARD_AT - 4_000));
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
  report(only!, since(HEARD_AT - 4_000));
  pass(3_000);
  report(only!, { status: "ended", isPlaying: false });
  await queueBack();
  assert.deepEqual(history(), [["11", -4_000, 7, "completed"]]);
});

test("a pause before the queue is back isn't listened to", async () => {
  native.resumed = true;
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  report(first!, since(HEARD_AT));
  pass(2_000);
  report(first!, {
    isPlaying: false,
    playWhenReady: false,
    listening: { startedAt: HEARD_AT, listenedMs: 2_000, playingSince: null },
  });
  pass(5_000);
  const listening = { startedAt: HEARD_AT, listenedMs: 2_000, playingSince: HEARD_AT + 7_000 };
  report(first!, { listening });
  await queueBack();
  pass(10_000);
  moveTo(second!, "auto");
  assert.deepEqual(history()[0], ["11", 0, 12, "completed"]);
});

test("a song that comes round to itself past a broken one is played through, then plays anew (#2743)", async () => {
  const [first] = await startJs({ ...albumQueue(["11", "12"]), repeat: "all" });
  report(first!, since(HEARD_AT));
  await queueBack();
  pass(200_000);
  moveTo(first!, "auto");
  assert.deepEqual(history(), [
    ["11", 0, 200, "completed"],
    ["11", 200_000, 0, "going on"],
  ]);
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
  report(first!, since(HEARD_AT));
  await queueBack();
  assert.equal(rows[0]?.song?.title, "Invented");
});

test("with YT Music off, a new process keeps the queue's streamed songs, up at the next that can play", async () => {
  const song = { title: "Invented", artists: ["Someone"], album: null, durationMs: DURATION_MS };
  const more = { artworkUrl: null, explicit: false, albumId: null };
  const streamed = ["aaaaaaaaaaa", "bbbbbbbbbbb"];
  for (const videoId of streamed)
    savedYtTracks.push(tracks.toYtQueueTrack({ ...song, ...more, videoId }, null));
  const [a, b] = streamed.map((videoId) => `yt:${videoId}`);
  const saved = albumQueue(["11", a!, b!, "12"]);
  session = { ...saved, index: 1 };
  ytMusic.on = false;
  native.gate.resolve();
  runtime = ManagedRuntime.make(layer as unknown as Layer.Layer<unknown>);
  await runtime.runPromise(Effect.void);
  await settled();
  const back = queue.queueState.get();
  assert.deepEqual(songs(), ["11", a, b, "12"]);
  assert.equal(back.index, 3);
  await runtime.runPromise(
    queue.Queue.use((service) =>
      service.dispatch({ type: "setRepeat", mode: "all" }),
    ) as Effect.Effect<void>,
  );
  await runtime.runPromise(queue.Queue.use((service) => service.flush) as Effect.Effect<void>);
  await settled();
  assert.deepEqual(
    kept?.entries.map(({ trackId }) => trackId),
    ["11", a, b, "12"],
  );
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
  report(first!, since(HEARD_AT - 62_000));
  pass(1_000);
  await queueBack();
  pass(29_000);
  moveTo(second!, "auto");
  assert.deepEqual(history(), [
    ["11", -62_000, 92, "completed"],
    ["12", 30_000, 0, "going on"],
  ]);
});

test("what played while JS was away counts once JS is back", async () => {
  // JS went away 2 s into the song, and is back a minute later.
  onRecord = { ...goingOn, listenedMs: 2_000, counted: false };
  rows = [onRecord];
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  report(first!, since(HEARD_AT - 62_000));
  await queueBack();
  pass(10_000);
  moveTo(second!, "seek");
  assert.deepEqual(history(), [
    ["11", -62_000, 72, "skipped"],
    ["12", 10_000, 0, "going on"],
  ]);
  assert.equal(rows[0]!.counted, true);
});

test("a song the player went on to while JS was away has its play from its start", async () => {
  onRecord = goingOn;
  rows = [goingOn];
  const saved = albumQueue(["11", "12"]);
  await startJs(saved);
  report(saved.entries[1]!.key, since(HEARD_AT - 60_000));
  await queueBack();
  pass(10_000);
  report(saved.entries[1]!.key, { status: "ended", isPlaying: false });
  assert.deepEqual(history().slice(1), [["12", -60_000, 70, "completed"]]);
});

test("a song fading out plays to its end over a file that won't open", async () => {
  const [first, second, third] = await startJs(albumQueue(["11", "12", "13"]));
  report(first!, since(HEARD_AT));
  await queueBack();
  pass(190_000);
  fadeInto(second!, 1);
  pass(1_000);
  report(second!, { status: "idle", isPlaying: false, fadePlaying: true });
  pass(100);
  moveTo(third!, "error");
  pass(8_900);
  emit("onCrossfade", { at: Date.now(), itemId: first!, fade: 1 });
  assert.deepEqual(history(), [
    ["11", 0, 200, "completed"],
    ["12", 190_000, 1, "interrupted"],
    ["13", 191_100, 0, "going on"],
  ]);
});

test("songs joined with no fade each keep their own listening (#2754)", async () => {
  const [first, second, third] = await startJs(albumQueue(["11", "12", "13"]));
  report(first!, since(HEARD_AT));
  await queueBack();
  // The service says the fade is over before the player's move reaches JS.
  pass(18_000);
  emit("onCrossfade", { at: Date.now(), itemId: first!, fade: 1 });
  report(first!);
  fadeInto(second!, 1);
  pass(14_000);
  emit("onCrossfade", { at: Date.now(), itemId: second!, fade: 2 });
  fadeInto(third!, 2);
  pass(5_000);
  assert.deepEqual(history(), [
    ["11", 0, 18, "completed"],
    ["12", 18_000, 14, "completed"],
    ["13", 32_000, 0, "going on"],
  ]);
});

test("Previous over a fade leaves the song played again all its listening", async () => {
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  report(first!, since(HEARD_AT));
  await queueBack();
  pass(190_000);
  fadeInto(second!, 1);
  pass(2_000);
  moveTo(first!, "seek");
  pass(10);
  // The service cuts the fade a little after JS hears of the move.
  emit("onCrossfade", { at: Date.now(), itemId: first!, fade: 1 });
  pass(190_000);
  fadeInto(second!, 2);
  pass(5_000);
  emit("onCrossfade", { at: Date.now(), itemId: first!, fade: 2 });
  assert.deepEqual(
    history().filter(([id]) => id === "11"),
    [
      ["11", 0, 192, "completed"],
      ["11", 192_000, 195.01, "completed"],
    ],
  );
});

test("the play on record ends once when its song is skipped before the queue is back", async () => {
  onRecord = goingOn;
  rows = [goingOn];
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  report(first!, since(HEARD_AT - 62_000));
  pass(2_000);
  moveTo(second!, "seek");
  await queueBack();
  assert.deepEqual(history(), [
    ["11", -62_000, 64, "skipped"],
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
  report(first!, since(HEARD_AT - 50));
  report(first!, since(HEARD_AT - 50));
  pass(130_000);
  moveTo(second!, "auto");
  assert.deepEqual(history(), [
    ["11", 0, 130, "completed"],
    ["12", 130_000, 0, "going on"],
  ]);
});

test("a file the player passed over has no play, and the queue follows to the next song", async () => {
  const [first, second, third] = await startJs(albumQueue(["11", "12", "13"]));
  report(first!, since(HEARD_AT));
  await queueBack();
  pass(130_000);
  // The second song's file won't open: the player moves on from it by itself.
  emit("onItemTransition", { itemId: second, reason: "auto", commandNumber: 0 });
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

/** The service tells of each lap, then that it plays; the controller echoes only the first (#2775). */
const lap = (key: string, echo = false): void => {
  moveTo(key, "repeat");
  if (echo) report(key, { positionMs: 0 });
};

for (const kind of ["Library", "streamed"] as const) {
  test(`each lap on Repeat One is a play of its own (${kind}) (#2775)`, async () => {
    const id = kind === "Library" ? "11" : "yt:aaaaaaaaaaa";
    const [first, second] = await startJs({ ...albumQueue([id, "12"]), repeat: "one" });
    report(first!, { ...since(HEARD_AT), durationMs: 18_000 });
    await queueBack();
    pass(18_000);
    lap(first!, true);
    // A pause, and a seek back that isn't to the start, stay in their lap.
    pass(6_000);
    report(first!, { isPlaying: false, playWhenReady: false });
    pass(30_000);
    report(first!);
    pass(2_000);
    emit("onSeek", { itemId: first, fromMs: 8_000, toMs: 5_000, at: Date.now() });
    pass(13_000);
    lap(first!);
    pass(18_000);
    lap(first!);
    pass(4_000);
    moveTo(second!, "seek");
    assert.deepEqual(history(), [
      [id, 0, 18, "completed"],
      [id, 18_000, 21, "completed"],
      [id, 69_000, 18, "completed"],
      [id, 87_000, 4, "skipped"],
      ["12", 91_000, 0, "going on"],
    ]);
    assert.deepEqual(
      rows.map(({ counted }) => counted),
      [true, true, true, false, false],
    );
  });
}

test("a late word of the lap before changes nothing of the new lap (#2775)", async () => {
  const [first, second] = await startJs({ ...albumQueue(["11", "12"]), repeat: "one" });
  report(first!, since(HEARD_AT));
  await queueBack();
  pass(18_000);
  lap(first!);
  report(first!, { positionMs: 17_990 });
  pass(18_000);
  moveTo(second!, "auto");
  assert.deepEqual(history(), [
    ["11", 0, 18, "completed"],
    ["11", 18_000, 18, "completed"],
    ["12", 36_000, 0, "going on"],
  ]);
});

test("a pause pressed as a lap ends isn't listened to (#2775)", async () => {
  const [first, second] = await startJs({ ...albumQueue(["11", "12"]), repeat: "one" });
  report(first!, since(HEARD_AT));
  await queueBack();
  pass(18_000);
  const pausedNow = { isPlaying: false, playWhenReady: false };
  report(first!, pausedNow);
  // The player goes round before the pause reaches it: the module tells the lap paused.
  emit("onItemTransition", { itemId: first, reason: "repeat", commandNumber: 0 });
  report(first!, { ...pausedNow, positionMs: 0 });
  pass(3_600_000);
  report(first!, { positionMs: 0 });
  pass(18_000);
  moveTo(second!, "auto");
  assert.deepEqual(history(), [
    ["11", 0, 18, "completed"],
    ["11", 3_618_000, 18, "completed"],
    ["12", 3_636_000, 0, "going on"],
  ]);
});

/** Song 11's play as JS saved it going away, 17.5 s into a lap of 18 s that began as HEARD_AT did. */
const lapOnRecord = (): PlayEvent => ({ ...goingOn, startedAt: HEARD_AT, listenedMs: 17_500 });

test("a lap that ends before JS, back, hears from the player is one new play (#2775)", async () => {
  rows = [(onRecord = lapOnRecord())];
  const [only] = await startJs({ ...albumQueue(["11"]), repeat: "one" });
  pass(19_000);
  // The module had no player to tell the lap by: its first report says when the new one began.
  report(only!, since(HEARD_AT + 18_000));
  await queueBack();
  pass(17_000);
  lap(only!);
  assert.deepEqual(history(), [
    ["11", 0, 17.5, "going on"],
    ["11", 18_000, 18, "completed"],
    ["11", 36_000, 0, "going on"],
  ]);
});

test("a lap that ends before the queue is back is told once (#2775)", async () => {
  rows = [(onRecord = lapOnRecord())];
  const [only] = await startJs({ ...albumQueue(["11"]), repeat: "one" });
  pass(17_600);
  report(only!, since(HEARD_AT));
  pass(400);
  emit("onItemTransition", { itemId: only, reason: "repeat", commandNumber: 0 });
  report(only!, since(HEARD_AT + 18_000));
  await queueBack();
  pass(2_000);
  lap(only!);
  assert.deepEqual(history(), [
    ["11", 0, 18, "completed"],
    ["11", 18_000, 2, "completed"],
    ["11", 20_000, 0, "going on"],
  ]);
});

test("each lap of a song of 15 s or less counts when played to its end (#2775)", async () => {
  const [only] = await startJs({ ...albumQueue(["11"]), repeat: "all" });
  report(only!, { ...since(HEARD_AT), durationMs: 10_000 });
  await queueBack();
  for (let laps = 0; laps < 3; laps++) {
    pass(10_000);
    moveTo(only!, "repeat");
    report(only!, { positionMs: 0, durationMs: 10_000 });
  }
  assert.deepEqual(
    rows.map(({ listenedMs, counted }) => [listenedMs, counted]),
    [
      [10_000, true],
      [10_000, true],
      [10_000, true],
      [0, false],
    ],
  );
});

for (const reason of ["auto", "repeat"] as const) {
  test(`a song that ends into one that fails at once has one play (${reason}) (#2748)`, async () => {
    const [first, second] = await startJs(albumQueue(["11", "12"]));
    report(first!, since(HEARD_AT));
    await queueBack();
    pass(130_000);
    // The move and the failure arrive together, before the player's own state.
    const next = reason === "repeat" ? first! : second!;
    emit("onItemTransition", { itemId: next, reason, commandNumber: 0 });
    emit("onPlayerError", { itemId: next, message: "off", code: "ytDisabled" });
    const failed = { status: "idle", isPlaying: false, errorCode: "ytDisabled" } as const;
    report(next, { ...failed, playWhenReady: false, positionMs: 0, durationMs: null });
    await settled();
    assert.deepEqual(history(), [["11", 0, 130, "completed"]]);
    assert.equal(player.playbackState.get().errorCode, "ytDisabled");
  });
}

test("what the player reported of a queue that never came back starts no play in the next", async () => {
  native.resumed = true;
  const saved = albumQueue(["11", "12"]);
  await startJs(saved);
  native.saved = null;
  report(saved.entries[0]!.key, since(HEARD_AT));
  native.gate.resolve();
  await settled();
  pass(60_000);
  // A new queue counts its entries from the start again, so its keys are the old one's.
  queue.queueState.set(albumQueue(["21", "22"]));
  report(queue.queueState.get().entries[0]!.key);
  assert.deepEqual(history(), [["21", 60_000, 0, "going on"]]);
});

test("a queue the player resumes with JS up, after none came back, has its play", async () => {
  const saved = albumQueue(["11", "12"]);
  await startJs(saved);
  const kept = native.saved;
  native.saved = null;
  native.keys = [];
  native.gate.resolve();
  await settled();
  assert.deepEqual(queue.queuePickup.get(), { queue: null });
  native.saved = kept;
  native.keys = saved.entries.map((entry) => entry.key);
  native.resumed = true;
  pass(60_000);
  emit("onItemTransition", { itemId: native.keys[0], reason: "playlist", commandNumber: 0 });
  report(native.keys[0]!, since(HEARD_AT + 60_000));
  pass(1_000);
  await settled();
  assert.deepEqual(history(), [["11", 60_000, 1, "going on"]]);
});

test("a restore that fails says so, and nothing waits for it from then on", async () => {
  const [first] = await startJs(albumQueue(["11"]));
  native.gate.promise.catch(() => undefined);
  native.gate.reject(new Error("no player"));
  await settled();
  assert.deepEqual(queue.queuePickup.get(), { queue: null });
  report(first!, since(HEARD_AT));
  pass(1_000);
  // A new queue counts its entries from the start again, so its keys are the old one's.
  queue.queueState.set(albumQueue(["21"]));
  report(queue.queueState.get().entries[0]!.key);
  assert.deepEqual(history(), [["21", 1_000, 0, "going on"]]);
});

test("a phone queue resumed in Android Auto credits the car until disconnected (#2965)", async () => {
  native.resumed = true;
  native.connected = true;
  const [first, second, third] = await startJs(albumQueue(["11", "12", "13"]));
  report(first!, since(HEARD_AT - 4_000));
  await queueBack();
  pass(30_000);
  moveTo(second!, "auto");
  pass(30_000);
  emit("onAutoLyrics", { on: false, carConnected: false });
  moveTo(third!, "auto");
  assert.deepEqual(
    rows.map((row) => row.source),
    ["auto", "auto", "phone"],
  );
});

test("Auto connecting just after playback starts keeps one play in the car (#2965)", async () => {
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  await queueBack();
  report(first!, { positionMs: 0 });
  pass(2_000);
  emit("onAutoLyrics", { on: false, carConnected: true });
  pass(28_000);
  moveTo(second!, "auto");
  assert.deepEqual(
    rows.map(({ source, listenedMs }) => [source, listenedMs]),
    [
      ["auto", 30_000],
      ["auto", 0],
    ],
  );
});

test("connecting after a song counts leaves it on the phone and credits the next to Auto", async () => {
  const [first, second] = await startJs(albumQueue(["11", "12"]));
  await queueBack();
  report(first!, { positionMs: 0 });
  pass(30_000);
  emit("onAutoLyrics", { on: false, carConnected: true });
  moveTo(second!, "auto");
  assert.deepEqual(
    rows.map((row) => row.source),
    ["phone", "auto"],
  );
});
