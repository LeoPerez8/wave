import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import * as Effect from "effect/Effect";

import {
  DEFAULT_DJ_SETTINGS,
  OWNER_MEMBER_ID,
  OWNER_TASTE_MEMBER,
  type MagicTasteAccount,
  type OrbitSong,
} from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const HARNESS = "__jamMagicQueueTest";
const harness = {
  ytMusic: true,
  /** Whether Don't play explicit is on. */
  clean: false,
  /** The owner's dislikes, by queue track id. */
  disliked: new Set<string>(),
  /** What a YouTube Music search answers. */
  search: null as unknown,
  /** Whether the queue starts once asked (`startMagicQueue`'s answer). */
  starts: true,
  /** What each start was asked: its seed, Library songs, streams and options. */
  started: [] as {
    seed: { id: string };
    rows: { id: number }[];
    streamed: { videoId: string }[];
    start: Record<string, unknown>;
  }[],
  /** The owner's In your orbit, as Home reads it. */
  ownOrbit: [] as unknown[],
  /** This Library's explicit songs, by id. */
  explicit: new Set<number>(),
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
      Effect.sync(() =>
        ids.map((id) => ({
          id,
          title: `Song ${id}`,
          explicit: harness.explicit.has(id) ? "explicit" : "clean",
        })),
      ),
  },
};
Object.assign(globalThis, { [HARNESS]: harness });

const effect = JSON.stringify(import.meta.resolve("effect/Effect"));
const shared = `globalThis.${HARNESS}`;
const [{ startJamMagicQueue }] = await loadWithStubs<[typeof import("./jamMagicQueue.ts")]>(
  [import.meta.resolve("./jamMagicQueue.ts")],
  {
    "@/library/LibraryStore": stubModule(
      `import * as Effect from ${effect};
       export const LibraryStore = Effect.sync(() => ${shared}.store);`,
    ),
    "@/settings/ytMusic": stubModule(`export const ytMusicEnabled = () => ${shared}.ytMusic;`),
    "@/settings/dontPlayExplicit": stubModule(
      `export const dontPlayExplicit = () => ${shared}.clean;`,
    ),
    "@/library/dislikes": stubModule(`export const dislikedSongsNow = () => ${shared}.disliked;`),
    "./TasteProfile": stubModule(`export const latestTasteProfile = () => null;`),
    "@/ytmusic/askYtMusic": stubModule(
      `export const searchRecordingInTurn = async () => ${shared}.search;`,
    ),
    "@/home/mostListenedRecentlyRead": stubModule(
      `import * as Effect from ${effect};
       export const readMostListenedRecently = () => Effect.sync(() => ${shared}.ownOrbit);`,
    ),
    "@/localisation/localisation": stubModule(
      `export const currentLocalisation = () => ({ strings: { dj: { modeJam: "Jam" } } });`,
    ),
    "./songRadioSession": stubModule(`export const MAGIC_RADIO_DEADLINE_MS = 8000;`),
    "./MagicQueue": stubModule(
      `import * as Effect from ${effect};
       export const startMagicQueue = (seed, rows, streamed, _continuation, start) =>
         Effect.sync(() => {
           ${shared}.started.push({ seed, rows, streamed, start });
           return ${shared}.starts;
         });`,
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

/** Each summary is built at its own time: this phone reads its Library's songs once a summary. */
let built = 1_000;
const person = (name: string, orbit: readonly OrbitSong[]): MagicTasteAccount => ({
  accountId: `acc-${name.toLowerCase()}`,
  name,
  photo: null,
  summary: {
    at: built++,
    orbit,
    taste: {
      songs: orbit.map(({ recordingKey }) => [recordingKey, 1] as const),
      artists: [],
      genres: [],
    },
    disliked: [],
  },
});

/** Marina's orbit opens on a streamed song, and holds one the Library has, which Caio has too. */
const people = () => ({
  marina: person("Marina", [song("m-top", "vm"), song("shared", null)]),
  caio: person("Caio", [song("shared", null), song("c-two", "vc")]),
});

/** The owner's In your orbit: 9 Library songs, 41 to 49. */
const OWN = Array.from({ length: 9 }, (_, n) => ({
  source: "library",
  song: { id: 41 + n, title: `Mine ${n}` },
}));
const OWN_IDS = OWN.map((tile) => String(tile.song.id));

beforeEach(() => {
  harness.ytMusic = true;
  harness.clean = false;
  harness.disliked = new Set();
  harness.explicit = new Set();
  harness.search = null;
  harness.starts = true;
  harness.started = [];
  harness.ownOrbit = [];
  harness.library = new Map([["shared", 7]]);
});

test("Play starts a Magic Queue of the people picked, opening on the song they share", async () => {
  harness.ownOrbit = OWN;
  const { marina, caio } = people();
  const members = [OWNER_TASTE_MEMBER, marina, caio];

  const outcome = await run(startJamMagicQueue(members, DEFAULT_DJ_SETTINGS));

  assert.equal(outcome, "started");
  const [{ seed, rows, streamed, start }] = harness.started as [(typeof harness.started)[number]];
  assert.equal(seed.id, "jam:acc-marina,acc-caio");
  assert.equal(start.startedFrom, "jam");
  assert.deepEqual(start.tasteMembers, members);
  assert.equal(start.dj, DEFAULT_DJ_SETTINGS);
  assert.deepEqual(
    rows.map((row) => String(row.id)),
    ["7", ...OWN_IDS],
  );
  assert.deepEqual(
    streamed.map((each) => each.videoId),
    ["vm", "vc"],
  );
  assert.deepEqual(start.first, ["7", ...OWN_IDS, "yt:vm", "yt:vc"]);
  assert.deepEqual(
    [...(start.seedMembers as ReadonlyMap<string, readonly string[]>)],
    [
      ["7", ["acc-marina", "acc-caio"]],
      ...OWN_IDS.map((id) => [id, [OWNER_MEMBER_ID]]),
      ["yt:vm", ["acc-marina"]],
      ["yt:vc", ["acc-caio"]],
    ],
  );
});

test("a disliked or explicit-filtered song never opens it", async () => {
  const { marina, caio } = people();
  harness.disliked = new Set(["7"]);
  await run(startJamMagicQueue([marina, caio], DEFAULT_DJ_SETTINGS));
  assert.deepEqual(harness.started[0]?.start.first, ["yt:vm", "yt:vc"]);

  harness.started = [];
  harness.disliked = new Set();
  harness.clean = true;
  harness.explicit = new Set([7]);
  await run(startJamMagicQueue([marina, caio], DEFAULT_DJ_SETTINGS));
  assert.deepEqual(harness.started[0]?.start.first, ["yt:vm", "yt:vc"]);
});

test("with every song it could open on disliked, it doesn't start", async () => {
  harness.ytMusic = false;
  harness.disliked = new Set(["7"]);
  const { marina, caio } = people();

  assert.equal(await run(startJamMagicQueue([marina, caio], DEFAULT_DJ_SETTINGS)), "empty");
  assert.deepEqual(harness.started, []);
});

test("a song that can't be found is left out, and the next one opens", async () => {
  harness.library = new Map();
  const { marina, caio } = people();

  await run(startJamMagicQueue([marina, caio], DEFAULT_DJ_SETTINGS));

  const [{ start }] = harness.started as [(typeof harness.started)[number]];
  assert.deepEqual(start.first, ["yt:vm", "yt:vc"]);
});

test("with nothing that can play, nothing starts and DJ says the Jam came back empty", async () => {
  harness.ytMusic = false;
  harness.library = new Map();
  const { marina, caio } = people();

  const outcome = await run(startJamMagicQueue([marina, caio], DEFAULT_DJ_SETTINGS));

  assert.equal(outcome, "empty");
  assert.deepEqual(harness.started, []);
});

test("DJ closed while the Jam was read: nothing starts", async () => {
  const closed = new AbortController();
  closed.abort();
  const { marina, caio } = people();

  const outcome = await run(startJamMagicQueue([marina, caio], DEFAULT_DJ_SETTINGS, closed.signal));

  assert.equal(outcome, "failed");
  assert.deepEqual(harness.started, []);
});

test("a queue that doesn't start says so", async () => {
  harness.starts = false;
  const { marina, caio } = people();

  assert.equal(await run(startJamMagicQueue([marina, caio], DEFAULT_DJ_SETTINGS)), "failed");
});

test("the Adjust choices made in Jam are the ones the next Jam keeps", async () => {
  const { marina, caio } = people();
  const settings = { ...DEFAULT_DJ_SETTINGS, variety: "low" as const, newMusic: 5 as const };

  await run(startJamMagicQueue([marina, caio], settings));

  const [{ start }] = harness.started as [(typeof harness.started)[number]];
  assert.deepEqual(start.dj, settings);
});
