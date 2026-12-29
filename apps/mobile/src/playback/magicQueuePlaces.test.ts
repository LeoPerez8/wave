/**
 * The place the app log gives the songs `MagicQueue.ts` queues itself (docs/spec.md, App log,
 * Magic Queue plays): the song a DJ queue opens on, and a late batch's stand-ins.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import {
  EMPTY_QUEUE,
  MAGIC_QUEUE_CONTEXT,
  djArtistTile,
  magicArtistKey,
  magicPlay,
  rankRadioSongs,
  recordedPlayContext,
  reduceQueue,
  startMagicQueue,
  type MagicSession,
  type PlayEnd,
  type PlayEvent,
  type QueueCommand,
  type QueueState,
} from "@wave/core";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";

import { makeExternalStore } from "@wave/client/externalStore";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

const service = <A>(name: string, value: A) =>
  Context.Reference<A>(`magicQueuePlaces/${name}`, { defaultValue: () => value });

const row = (id: number) => ({
  id,
  title: `Invented ${id}`,
  artist: "Someone",
  artistIds: [1],
  path: `/invented-${id}.flac`,
});

const queueState = makeExternalStore<QueueState>(EMPTY_QUEUE);
const harness = {
  queueState,
  makeExternalStore,
  lines: [] as string[],
  /** When the plays started that were marked as the listener's choice. */
  chosen: [] as number[],
  covers: [] as string[],
  queueTracks: makeExternalStore<ReadonlyMap<string, unknown>>(new Map()),
  trackOf: (ytSong: { videoId: string; title: string; durationMs: number }) => ({
    id: `yt:${ytSong.videoId}`,
    title: ytSong.title,
    artist: "Someone",
    durationMs: ytSong.durationMs,
    thumbPath: null,
    ytSong,
  }),
  started: (_play: PlayEvent): void => {},
  ended: null as ((end: PlayEnd) => void) | null,
  /** Runs once a command's songs are in the queue, before its dispatch ends, as the player does. */
  queued: (): void => {},
  failsToQueue: false,
  snapshot: {
    library: { songs: [row(1), row(2), row(3)], artists: [], topArtists: [] },
    catalog: [],
    graph: null,
  },
  candidates: [] as unknown[],
  /** Loads the Last.fm index, for the count of a batch's genres. */
  lastFmFills: (): Promise<() => boolean> => Promise.resolve(() => false),
  /** The plays the history says are removed. */
  removed: [] as number[],
  libraryChange: (_change: { kind: string; edited?: unknown }): void => {},
  /** Each play end's listener: the play log's, then what the session learns. */
  endings: [] as ((end: PlayEnd & { playId: number | null; removed: boolean }) => void)[],
  /** What the batch's taste is, once it's derived; null while no batch asks. */
  batchTaste: (): Effect.Effect<unknown> => Effect.succeed(null),
  radioRead: (): Effect.Effect<unknown> => Effect.never,
  ranked: [] as { taste: unknown; signals: number }[],
  LibraryStore: service("LibraryStore", {
    songPlayedBefore: () => Effect.succeed(false),
    artistPlayedBefore: () => Effect.succeed(null),
    removedPlaysAmong: (ids: readonly number[]) =>
      Effect.sync(() => harness.removed.filter((id) => ids.includes(id))),
  }),
  YtMusic: service("YtMusic", {}),
  Player: service("Player", {}),
  Queue: service("Queue", {
    dispatch: (command: QueueCommand) =>
      Effect.gen(function* () {
        if (harness.failsToQueue) return yield* Effect.fail("not queued");
        queueState.set(reduceQueue(queueState.get(), command, () => 0).state);
        harness.queued();
      }),
  }),
};
const HARNESS = "__magicQueuePlacesTest";
Object.assign(globalThis, { [HARNESS]: harness });
const shared = `globalThis.${HARNESS}`;
const store = (value: string) => `${shared}.makeExternalStore(${value})`;

const FAKES = {
  "expo-sqlite/kv-store": {
    Storage: `{ getItemSync: () => null, setItemSync: () => {} }`,
  },
  "@/home/recommendationSnapshot": {
    recommendationSnapshot: `{
      peek: () => ${shared}.snapshot,
      library: Effect.succeed(${shared}.snapshot.library),
      get: Effect.succeed(${shared}.snapshot),
    }`,
  },
  "@/home/artistGenres": { magicProfileOfSteps: `function* () { return () => null; }` },
  "@/lib/discoverSettings": {
    discoverSliders: store(`{ faithfulness: 2, popularity: 2 }`),
    magicQueueMoods: store(`[]`),
    magicSessionMoodsNow: `() => []`,
  },
  "@/lib/backgroundWork": { freeTurnEffect: `Effect.void` },
  "@/library/dislikes": { dislikedSongsNow: `() => new Set()` },
  "@/library/libraryChanges": {
    onLibraryChange: `(listener) => { ${shared}.libraryChange = listener; return () => {}; }`,
  },
  "@/library/LibraryStore": { LibraryStore: `${shared}.LibraryStore` },
  "@wave/client": { songHasFile: `(song) => song.path !== null` },
  "@wave/client/genreClassifier": { lastFmFills: `() => ${shared}.lastFmFills()` },
  "@/dj/djDone": { djBatchReadMayResume: `() => false` },
  "@/ytmusic/candidateCatalog": { whileBatchQueues: `(effect) => effect` },
  "@/ytmusic/YtMusic": { YtMusic: `${shared}.YtMusic` },
  "@/log/appLog": {
    appLog: `(level, tag, message) => { if (tag === "MagicQueue") ${shared}.lines.push(message); }`,
  },
  "@/settings/continueQueue": { continueQueueOn: `() => false` },
  "@/settings/ytMusic": { ytMusicEnabled: `() => true` },
  "./magicQueueRadio": {
    magicQueueDjLibraryRanking: `() => Effect.succeed({ matched: [], unknown: [] })`,
    magicQueueFirstRadioSong: `() => Effect.succeed(null)`,
    magicQueueYtCandidates: `(session, seeds, library, { taste }) => Effect.sync(() => {
      ${shared}.ranked.push({ taste, signals: (session.radioSignals ?? []).filter((signal) => !signal.playRemoved).length });
      return { candidates: ${shared}.candidates, likedCandidates: [], rankings: [{ songs: ${shared}.candidates, genresOf: () => null }], refilled: null };
    })`,
    // A late batch: its radios never answer, unless a test has them.
    startMagicRadioRead: `() => ${shared}.radioRead()`,
    releaseMagicRadioRead: `() => Effect.void`,
  },
  "./Player": {
    Player: `${shared}.Player`,
    playbackState: store(`{ isPlaying: true, item: null }`),
  },
  "./magicDiscoveries": {
    createMagicDiscoveries: `() => ({ add: () => {}, settle: () => {}, chose: (at) => ${shared}.chosen.push(at) })`,
  },
  "./PlayHistory": {
    playTracker: store(`{ play: { startedAt: 7_000 } }`),
    onPlayStarted: `(listener) => { ${shared}.started = listener; return () => {}; }`,
    // The play log listens first, then what the session learns.
    onPlayEnded: `(listener) => { ${shared}.ended ??= listener; ${shared}.endings.push(listener); return () => {}; }`,
  },
  "./Queue": {
    Queue: `${shared}.Queue`,
    queueState: `${shared}.queueState`,
    toQueueTrack: `(song) => ({ ...song, id: String(song.id) })`,
  },
  "./magicSongs": {
    // Slower than the queue's change, as reading the songs is.
    magicSignalsOf: `(kind, ids) => Effect.as(Effect.sleep(1), ids.map((trackId) => ({
      kind,
      song: { trackId, artists: [], genre: null, style: null },
    })))`,
  },
  "./queueTracks": {
    queueTracks: `${shared}.queueTracks`,
    toYtQueueTrack: `(ytSong) => ${shared}.trackOf(ytSong)`,
  },
  "./fillingPlay": { fillingPlay: store(`null`) },
  "./queueLengths": { makeQueueLengths: `() => ({ of: () => null })` },
  "./orbitLibrary": {
    readSessionOrbitLibraries: `() => Effect.void`,
    sessionOrbitLibraryId: `() => null`,
  },
  "./TasteProfile": {
    latestTasteProfile: `() => null`,
    tasteProfileForBatch: `() => ${shared}.batchTaste()`,
    tasteProfileForRecommendation: `() => Effect.void`,
  },
  "./ytQueueTracks": {
    cacheYtCoversInBackground: `(songs) => Effect.sync(() => { for (const song of songs) ${shared}.covers.push(song.videoId); })`,
    ytQueueTrack: `() => Effect.die("playback waited for artwork")`,
  },
};

const MODULES = ["./MagicQueue.ts", "./magicSessionStore.ts", "./magicGenreLog.ts"].map((path) =>
  import.meta.resolve(path),
);
/** Loaded for real: the session, its log and what runs them. */
const REAL =
  /^(react|effect\/.*|@wave\/core|@wave\/client\/externalStore|\.\/magic(SessionStore|PlayLog|GenreLog|OpeningPass)|@\/lib\/(oneAtATime|stepped)|@\/library\/backgroundReads)$/;
const [magicQueue, { magicSession }] = await loadWithStubs<
  [typeof import("./MagicQueue.ts"), typeof import("./magicSessionStore.ts")]
>(MODULES as never, stubImports(MODULES, REAL, FAKES));

const candidates = (ids: readonly string[]) =>
  rankRadioSongs(
    { artists: ["Someone"] },
    {
      pages: [],
      library: ids.map((trackId) => ({
        trackId,
        title: `Invented ${trackId}`,
        artists: [magicArtistKey("Someone")],
        genre: null,
        style: null,
      })),
    },
  );

const playOf = (session: MagicSession, trackId: string): PlayEvent => ({
  trackId,
  context: recordedPlayContext({ kind: MAGIC_QUEUE_CONTEXT, id: session.id }, session),
  startedAt: 1_000,
  listenedMs: 200_000,
  durationMs: 200_000,
  endReason: "completed",
  counted: true,
  source: "phone",
});

const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn++) await setImmediate();
};

/** A Magic Queue playing its last song, "1", as the module picks it up at launch. */
const lastSongPlaying = async (): Promise<MagicSession> => {
  const { session } = startMagicQueue(
    { kind: "track", id: "1", title: "Invented 1" },
    [{ trackId: "1", artists: [magicArtistKey("Someone")], genre: null, style: null }],
    { id: "session", random: () => 0, startedFrom: "home" },
  )!;
  const late = { ...session, batches: 1 };
  magicSession.set(late);
  queueState.set(
    reduceQueue(EMPTY_QUEUE, {
      type: "play",
      trackIds: ["1"],
      context: { kind: MAGIC_QUEUE_CONTEXT, id: late.id },
    }).state,
  );
  running = Effect.runFork(Layer.launch(magicQueue.layer as Layer.Layer<never>));
  await settled();
  return late;
};

let running: Fiber.Fiber<unknown, unknown> | null = null;

beforeEach(() => {
  harness.lines = [];
  harness.chosen = [];
  harness.queueTracks.set(new Map());
  harness.queued = () => {};
  harness.failsToQueue = false;
  harness.ended = null;
  harness.endings = [];
  harness.removed = [];
  harness.ranked = [];
  harness.candidates = [];
  harness.lastFmFills = () => Promise.resolve(() => false);
  harness.batchTaste = () => Effect.succeed(null);
  harness.radioRead = () => Effect.never;
  queueState.set(EMPTY_QUEUE);
  magicSession.set(null);
});

afterEach(async () => {
  if (running !== null) await Effect.runPromise(Fiber.interrupt(running));
  running = null;
});

test("a DJ queue that opens on its batch's first song calls it the first", async () => {
  harness.candidates = candidates(["1", "2"]);
  const outcome = await Effect.runPromise(
    magicQueue.startDjMagicQueue([djArtistTile("Someone")!], {} as never) as Effect.Effect<unknown>,
  );
  assert.equal(outcome, "started");
  const session = magicSession.get()!;
  assert.deepEqual(
    queueState.get().entries.map(({ trackId }) => magicPlay(session, playOf(session, trackId))?.at),
    ["first", { batch: 1, place: 2 }],
  );
});

test("a stand-in that starts and ends as it's queued has its line", async () => {
  harness.queued = () => {
    const play = playOf(magicSession.get()!, queueState.get().entries[1]!.trackId);
    harness.started({ ...play, listenedMs: 0, counted: false });
    harness.ended!({ byNext: false, play });
  };
  await lastSongPlaying();
  assert.deepEqual(
    harness.lines
      .filter((line) => line.startsWith("Magic Queue play"))
      .map((line) => line.replace(/ queue=[0-9a-f]{8}$/, "")),
    [
      "Magic Queue play: start=home place=stand-in source=file new=yes genre=unknown end=completed heard=200s",
    ],
  );
});

test("stand-ins that couldn't be queued aren't held as queued", async () => {
  harness.failsToQueue = true;
  const before = await lastSongPlaying();
  assert.ok(harness.lines.some((line) => line.startsWith("Library stand-in failed")));
  const { picks: _before, ...kept } = before;
  const { picks: _after, ...after } = magicSession.get()!;
  assert.deepEqual(after, kept);
});

test("Undo of a removal takes back what it taught, even before it was learned", async () => {
  await lastSongPlaying();
  const signals = () =>
    (magicSession.get()?.radioSignals ?? []).map(({ kind, song }) => `${kind} ${song.trackId}`);
  const send = (command: QueueCommand) =>
    queueState.set(reduceQueue(queueState.get(), command, () => 0).state);
  const learned = () => new Promise((resolve) => setTimeout(resolve, 30));
  send({ type: "append", trackIds: ["5", "6"] });
  const before = queueState.get();
  const keyOf = (trackId: string) => before.entries.find((entry) => entry.trackId === trackId)!.key;

  send({ type: "removeEntries", keys: [keyOf("5"), keyOf("6")] });
  await learned();
  assert.deepEqual(signals(), ["removed 5", "removed 6"]);
  send({ type: "addToQueue", trackIds: ["7"] });
  await learned();
  send({ type: "undoRemoveEntries", keys: [keyOf("5"), keyOf("6")], before });
  await learned();
  assert.deepEqual(signals(), ["added 7"]);

  // Undone at once, the removal's own signal still on its way.
  const again = queueState.get();
  send({ type: "removeEntries", keys: [keyOf("5")] });
  send({ type: "undoRemoveEntries", keys: [keyOf("5")], before: again });
  await learned();
  assert.deepEqual(signals(), ["added 7"]);
});

/** Time for what a play or a removal taught to be read and saved. */
const learned = () => new Promise((resolve) => setTimeout(resolve, 30));
const counted = () =>
  (magicSession.get()?.radioSignals ?? []).flatMap(({ kind, play, playRemoved }) =>
    playRemoved ? [] : [`${kind} ${play}`],
  );
const playedThrough = (playId: number | null) => {
  const play = playOf(magicSession.get()!, "1");
  for (const listener of harness.endings) listener({ play, byNext: false, playId, removed: false });
};
/** Plays left the history or came back, here or by the Wave account. */
const historyEdited = (removed: number[]) => {
  harness.removed = removed;
  harness.libraryChange({ kind: "plays", edited: "any" });
};

test("a play removed after it ended stops counting in the running queue, and Undo puts it back", async () => {
  await lastSongPlaying();
  // The same song twice, once by the owner.
  playedThrough(41);
  playedThrough(42);
  await learned();
  assert.deepEqual(counted(), ["playedThrough 41", "playedThrough 42"]);
  historyEdited([41]);
  await learned();
  assert.deepEqual(counted(), ["playedThrough 42"]);
  historyEdited([]);
  await learned();
  assert.deepEqual(counted(), ["playedThrough 41", "playedThrough 42"]);

  // Removed at once, its own signal still on its way.
  playedThrough(43);
  historyEdited([43]);
  await learned();
  assert.deepEqual(counted(), ["playedThrough 41", "playedThrough 42"]);
});

test("a play written or linked, with none removed, asks nothing of the history", async () => {
  await lastSongPlaying();
  playedThrough(41);
  await learned();
  harness.removed = [41];
  harness.libraryChange({ kind: "plays" });
  await learned();
  assert.deepEqual(counted(), ["playedThrough 41"]);
});

test("a batch waits for the taste an edit put out of date, and ranks with it", async () => {
  const taste = { songs: new Map(), artists: new Map(), genres: new Map() };
  let derived: (() => void) | undefined;
  harness.radioRead = () => Effect.succeed({});
  harness.batchTaste = () =>
    Effect.promise(() => new Promise<void>((resolve) => (derived = resolve))).pipe(
      Effect.as(taste),
    );
  await lastSongPlaying();
  await learned();
  assert.equal(harness.ranked.length, 0);
  derived!();
  await learned();
  assert.equal(harness.ranked[0]?.taste, taste);
});

test("a streamed start dispatches before caching the cover", async () => {
  await lastSongPlaying();
  const song = {
    videoId: "cover",
    title: "Test",
    artists: ["Artist"],
    album: null,
    durationMs: 180000,
    artworkUrl: "https://example.org/cover",
    explicit: false,
  };
  harness.covers.length = 0;
  let dispatched = false;
  harness.queued = () => {
    dispatched = true;
    assert.deepEqual(harness.covers, []);
  };
  try {
    await Effect.runPromise(
      magicQueue.startStreamedMagicQueue(song, { startedFrom: "menu" }) as Effect.Effect<unknown>,
    );
    assert.ok(dispatched);
    assert.deepEqual(harness.covers, ["cover"]);
  } finally {
    harness.queued = () => {};
  }
});

test("a Magic Queue started from the song playing marks that play, and one from another song doesn't", async () => {
  const streamed = (videoId: string) => ({
    videoId,
    title: `Invented ${videoId}`,
    artists: ["Someone"],
    album: null,
    durationMs: 200_000,
    artworkUrl: null,
    explicit: false,
  });
  await lastSongPlaying();
  const playing = harness.trackOf(streamed("playing"));
  harness.queueTracks.set(new Map([[playing.id, playing]]));
  const start = async (videoId: string) => {
    queueState.set(
      reduceQueue(EMPTY_QUEUE, {
        type: "play",
        trackIds: [playing.id],
        context: { kind: "album", id: "1" },
      }).state,
    );
    await Effect.runPromise(
      magicQueue.startStreamedMagicQueue(streamed(videoId), {
        startedFrom: "menu",
      }) as Effect.Effect<unknown>,
    );
  };
  await start("other");
  assert.deepEqual(harness.chosen, []);
  await start("playing");
  assert.deepEqual(harness.chosen, [7_000]);
});

const streamedCandidates = (videoIds: readonly string[]) =>
  rankRadioSongs(
    { artists: ["Someone"] },
    {
      pages: [
        {
          id: "radio",
          artists: ["Someone"],
          songs: videoIds.map((videoId) => ({
            videoId,
            title: `Invented ${videoId}`,
            artists: [`Artist ${videoId}`],
            album: null,
            albumId: null,
            durationMs: 200_000,
            artworkUrl: null,
            explicit: false,
          })),
        },
      ],
    },
  );
const genreLines = () => harness.lines.filter((line) => line.includes("batch genres"));

test("a batch is queued before its candidates' genres are counted, in one line", async () => {
  let loaded: ((fills: () => boolean) => void) | undefined;
  harness.lastFmFills = () => new Promise((resolve) => (loaded = resolve));
  harness.candidates = streamedCandidates(Array.from({ length: 30 }, (_, at) => `v${at}`));
  harness.radioRead = () => Effect.succeed({});
  await lastSongPlaying();
  await learned();
  const streams = queueState.get().entries.filter(({ trackId }) => trackId.startsWith("yt:"));
  assert.equal(streams.length, 10);
  assert.deepEqual(genreLines(), []);
  loaded!(() => true);
  await learned();
  assert.deepEqual(genreLines(), [
    "Magic Queue batch genres: ranked=30 own=0 artist=0 none=30 lastfm=30 taken=10 own=0 artist=0 none=10 lastfm=10",
  ]);
});

test("a batch another queue took the place of counts nothing", async () => {
  let derived: (() => void) | undefined;
  harness.candidates = streamedCandidates(["v1", "v2"]);
  harness.radioRead = () => Effect.succeed({});
  harness.batchTaste = () =>
    Effect.promise(() => new Promise<void>((resolve) => (derived = resolve)));
  await lastSongPlaying();
  await learned();
  queueState.set(EMPTY_QUEUE);
  derived!();
  await learned();
  assert.equal(harness.ranked.length, 1);
  assert.deepEqual(genreLines(), []);
});

test("a count that fails says so and leaves the batch queued", async () => {
  harness.lastFmFills = () => Promise.reject(new Error("no index"));
  harness.candidates = streamedCandidates(["v1", "v2"]);
  harness.radioRead = () => Effect.succeed({});
  await lastSongPlaying();
  await learned();
  assert.ok(queueState.get().entries.some(({ trackId }) => trackId === "yt:v1"));
  assert.deepEqual(genreLines(), ["Magic Queue batch genres not counted: Error"]);
});
