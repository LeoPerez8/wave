import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import * as Effect from "effect/Effect";

import type { OrbitSong } from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const HARNESS = "__orbitSongActionsTest";
const harness = {
  /** This Library's songs by recording key, and whether each has a file. */
  library: new Map<string, { id: number; playable: boolean }>(),
  /** What each play was given, and the notice it answers. */
  plays: [] as { entries: unknown[]; context: unknown }[],
  notice: null as string | null,
  toasts: [] as string[],
  store: {
    recordingTracks: (keys: readonly string[]) =>
      Effect.sync(
        () =>
          new Map(
            keys.flatMap((key) => {
              const track = harness.library.get(key);
              return track === undefined ? [] : [[key, track] as const];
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
const [{ playOrbitSong }] = await loadWithStubs<[typeof import("./orbitSongActions.ts")]>(
  [import.meta.resolve("./orbitSongActions.ts")],
  {
    "@/library/LibraryStore": stubModule(
      `import * as Effect from ${effect};
       export const LibraryStore = Effect.sync(() => ${shared}.store);`,
    ),
    "@/library/runtime": stubModule(
      `import * as Effect from ${effect};
       export const appRuntime = { runPromise: (work) => Effect.runPromise(work) };`,
    ),
    "@/localisation/localisation": stubModule(
      `export const currentLocalisation = () => ({
         strings: { playbackText: { couldntPlayTheSong: "Couldn't play the song" } },
       });`,
    ),
    "@/motion/pressedRect": stubModule(
      `export const pressedElement = () => null; export const runPressedAt = () => {};`,
    ),
    "@/overlay/overlay": stubModule(`export const followUp = () => {};`),
    "@/overlay/toast": stubModule(
      `export const showToast = async (text) => { ${shared}.toasts.push(text); };`,
    ),
    "@/ytmusic/YtSongActions": stubModule(`export const openYtSongActions = () => {};`),
    "./actions": stubModule(
      `export const playPlaylist = async (entries, start, context) => {
         ${shared}.plays.push({ entries, context });
         return ${shared}.notice;
       };`,
    ),
    "./ActionsMenu": stubModule(
      `export const openTrackActions = () => {}; export const openUnsearchedActions = () => {};`,
    ),
    "./orbitLibrary": stubModule(
      `export const readOrbitLibrary = () => { throw new Error("no orbit read for one song"); };
       export const orbitLibraryId = () => () => undefined;`,
    ),
  },
);

const song = (recordingKey: string, videoId: string | null): OrbitSong => ({
  recordingKey,
  videoId,
  title: `Title ${recordingKey}`,
  credit: "Ana & Bia",
  album: null,
  albumArtist: "Ana & Bia",
  durationMs: 200_000,
});

const recordingTracks = harness.store.recordingTracks;

beforeEach(() => {
  harness.store.recordingTracks = recordingTracks;
  harness.library = new Map([
    ["kept", { id: 7, playable: true }],
    ["missing", { id: 8, playable: false }],
  ]);
  harness.plays = [];
  harness.notice = null;
  harness.toasts = [];
});

test("a Listening now song plays alone: the Library's file of its recording first", async () => {
  await playOrbitSong(song("kept", "v1"));
  assert.deepEqual(harness.plays, [
    {
      entries: [{ source: "library", track: { id: 7, title: "Song 7" } }],
      context: { kind: "listeningNow", id: null },
    },
  ]);
  assert.deepEqual(harness.toasts, []);
});

test("without a file of it, it streams by its video, else is searched for", async () => {
  await playOrbitSong(song("missing", "v2"));
  await playOrbitSong(song("elsewhere", null));
  assert.deepEqual(
    harness.plays.map(({ entries }) => entries),
    [
      [
        {
          source: "stream",
          song: {
            videoId: "v2",
            title: "Title missing",
            artists: ["Ana", "Bia"],
            album: null,
            durationMs: 200_000,
            artworkUrl: null,
            explicit: false,
            albumId: null,
          },
        },
      ],
      [
        {
          source: "unsearched",
          song: {
            title: "Title elsewhere",
            artists: ["Ana", "Bia"],
            album: null,
            durationMs: 200_000,
            artworkUrl: null,
          },
        },
      ],
    ],
  );
});

test("when it can't play (YT Music off), a toast says why", async () => {
  harness.notice = "YT Music is off";
  await playOrbitSong(song("elsewhere", "v3"));
  assert.deepEqual(harness.toasts, ["YT Music is off"]);
});

test("when it can't be read, a toast says the song couldn't play", async () => {
  harness.store.recordingTracks = () => Effect.fail(new Error("closed")) as never;
  await playOrbitSong(song("kept", null));
  assert.deepEqual(harness.plays, []);
  assert.deepEqual(harness.toasts, ["Couldn't play the song"]);
});
