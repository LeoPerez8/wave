import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import * as Effect from "effect/Effect";

import type { MagicTasteAccount, OrbitSong } from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const HARNESS = "__orbitMagicQueueTest";
const harness = {
  ytMusic: true,
  /** What a YouTube Music search answers. */
  search: null as unknown,
  /** The queues started, by how. */
  started: [] as string[],
  /** Where each queue said it was started from. */
  startedFrom: [] as string[],
  /** The toasts shown. */
  toasts: [] as string[],
  /** This Library's songs with a file, by recording key. */
  library: new Map<string, number>(),
  store: {
    recordingTracks: (keys: readonly string[]) =>
      Effect.sync(
        () =>
          new Map(
            keys.flatMap((key) => {
              const id = harness.library.get(key);
              return id === undefined ? [] : [[key, { id, playable: true }] as const];
            }),
          ),
      ),
    songsByIds: (ids: readonly number[]) =>
      Effect.sync(() => ids.map((id) => ({ id, title: `Song ${id}` }))),
  },
};
Object.assign(globalThis, { [HARNESS]: harness });

const effect = JSON.stringify(import.meta.resolve("effect/Effect"));
const shared = `globalThis.${HARNESS}`;
const [{ startOrbitMagicQueue }] = await loadWithStubs<[typeof import("./orbitMagicQueue.ts")]>(
  [import.meta.resolve("./orbitMagicQueue.ts")],
  {
    "@/library/LibraryStore": stubModule(
      `import * as Effect from ${effect};
       export const LibraryStore = Effect.sync(() => ${shared}.store);`,
    ),
    "@/settings/ytMusic": stubModule(`export const ytMusicEnabled = () => ${shared}.ytMusic;`),
    "@/ytmusic/askYtMusic": stubModule(
      `export const searchRecordingInTurn = async () => ${shared}.search;`,
    ),
    "@/overlay/toast": stubModule(
      `export const showToast = async (text) => { ${shared}.toasts.push(text); };`,
    ),
    "@/localisation/localisation": stubModule(
      `export const currentLocalisation = () => ({
         strings: {
           playbackText: {
             yTMusicIsOffSoOnlyYourLibraryPlays: "YT Music is off",
             couldntPlayTheSong: "Couldn't play the song",
             couldntStartTheMagicQueue: "Couldn't start the Magic Queue",
           },
         },
       });`,
    ),
    "./MagicQueue": stubModule(
      `import * as Effect from ${effect};
       export const startMagicQueue = (seed, _songs, _streamed, _continuation, start) => Effect.sync(() => { ${shared}.started.push("library " + seed.id); ${shared}.startedFrom.push(start.startedFrom); });
       export const startStreamedMagicQueue = (song, start) => Effect.sync(() => { ${shared}.started.push("stream " + song.videoId); ${shared}.startedFrom.push(start.startedFrom); });`,
    ),
  },
);

/** Runs [work]: the stubbed `LibraryStore` gives the harness's store, so it needs none. */
const run = <A, E>(work: Effect.Effect<A, E, unknown>) =>
  Effect.runPromise(work as Effect.Effect<A, E>);

const song = (recordingKey: string, videoId: string | null): OrbitSong => ({
  recordingKey,
  videoId,
  title: `Title ${recordingKey}`,
  credit: "Artist",
  album: null,
  albumArtist: "Artist",
  durationMs: 200_000,
});

/** Dani's orbit: a song this Library has, one streamed by its video, one to search for. */
const dani: MagicTasteAccount = {
  accountId: "dani",
  name: "Dani",
  summary: {
    at: 1_000,
    orbit: [song("kept", null), song("streamed", "v1"), song("searched", null)],
    taste: { songs: [], artists: [], genres: [] },
    disliked: [],
  },
};

beforeEach(() => {
  harness.ytMusic = true;
  harness.search = null;
  harness.started = [];
  harness.startedFrom = [];
  harness.toasts = [];
  harness.library = new Map([["kept", 7]]);
});

test("a song that plays starts its queue and says nothing", async () => {
  await run(startOrbitMagicQueue(dani, 0));
  await run(startOrbitMagicQueue(dani, 1));

  assert.deepEqual(harness.started, ["library 7", "stream v1"]);
  assert.deepEqual(harness.toasts, []);
});

test("with YT Music off, a song the Library lacks says only the Library plays", async () => {
  harness.ytMusic = false;

  await run(startOrbitMagicQueue(dani, 1));

  assert.deepEqual(harness.started, []);
  assert.deepEqual(harness.toasts, ["YT Music is off"]);
});

test("a song whose search finds nothing says it couldn't play", async () => {
  await run(startOrbitMagicQueue(dani, 2));

  assert.deepEqual(harness.started, []);
  assert.deepEqual(harness.toasts, ["Couldn't play the song"]);
});

test("all 9 with nothing playable says why", async () => {
  // A newer summary, read again: this Library no longer has any of it.
  harness.library = new Map();
  harness.ytMusic = false;
  await run(startOrbitMagicQueue({ ...dani, summary: { ...dani.summary, at: 3_000 } }, "all"));
  assert.deepEqual(harness.toasts, ["YT Music is off"]);

  harness.ytMusic = true;
  const searchedOnly: MagicTasteAccount = {
    ...dani,
    summary: { ...dani.summary, at: 2_000, orbit: [song("searched", null)] },
  };
  await run(startOrbitMagicQueue(searchedOnly, "all"));

  assert.deepEqual(harness.started, []);
  assert.deepEqual(harness.toasts, ["YT Music is off", "Couldn't start the Magic Queue"]);
});

test("a queue from a song or from all of them names another account's orbit as its start", async () => {
  await run(startOrbitMagicQueue(dani, 0));
  await run(startOrbitMagicQueue(dani, 1));
  await run(startOrbitMagicQueue(dani, "all"));
  assert.deepEqual(harness.startedFrom, ["other-orbit", "other-orbit", "other-orbit"]);
});
