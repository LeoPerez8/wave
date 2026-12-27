import assert from "node:assert/strict";
import { test } from "node:test";
import type { BlendedDiscoverMix } from "@wave/core";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const pressed = (id: string) =>
  ({
    id,
    seed: { name: id, kind: "artist", from: "plays" },
    songs: [],
  }) satisfies BlendedDiscoverMix;
const file = { id: 1, title: "Library" };
const downloaded = { id: 2, title: "Downloaded" };
const tracks = new Map([[1, file]]);
const find = Object.assign(
  (song: { title: string }) => (song.title === downloaded.title ? downloaded : null),
  { tracks: () => tracks },
);
const model = {
  queue: {},
  enabled: true,
  read: () => Promise.resolve(find),
  current: (id: string, rows: typeof tracks) => {
    assert.equal(rows, tracks);
    if (id === "excluded") return null;
    return {
      ...pressed(id),
      songs: [
        { source: "library", track: { id: 1 } },
        { source: "library", track: { id: 3 } },
        { source: "stream", song: { title: "Downloaded" } },
        { source: "stream", song: { title: "Online" } },
      ],
    };
  },
  played: [] as unknown[][],
  errors: [] as unknown[],
};
Object.assign(globalThis, { __playHomeMix: model });
const state = "globalThis.__playHomeMix";
const [{ playHomeMix }] = await loadWithStubs<[typeof import("./playHomeMix.ts")]>(
  [import.meta.resolve("./playHomeMix.ts")],
  {
    "@/localisation/localisation": stubModule(
      'export const currentLocalisation=()=>({ strings:{discover:{openMixFailed:"Failed"}} });',
    ),
    "@/overlay/alert": stubModule(`export const showError=(_,error)=>${state}.errors.push(error);`),
    "@/playback/actions": stubModule(
      `export const playDiscoverSongs=(...args)=>{${state}.played.push(args)};`,
    ),
    "@/playback/Queue": stubModule(`export const queueState={get:()=>${state}.queue};`),
    "@/settings/ytMusic": stubModule(`export const ytMusicEnabled=()=>${state}.enabled;`),
    "@/ytmusic/libraryFinder": stubModule(`export const currentLibraryFinder=()=>${state}.read();`),
    "./discoverMixes": stubModule(
      `export const currentDiscoverMix=(...args)=>${state}.current(...args);`,
    ),
  },
);

test("a Home mix plays the current blend with files before streams and no removed files", async () => {
  model.played = [];
  await playHomeMix(pressed("a"));
  assert.deepEqual(model.played, [
    [
      [
        { source: "library", track: file },
        { source: "library", track: downloaded },
        { source: "stream", song: { title: "Online" } },
      ],
      undefined,
      { kind: "discoverMix", id: "a" },
      { shuffle: false },
    ],
  ]);
});

test("a slower mix cannot replace a newer mix, a changed queue, or play after YouTube Music is disabled", async () => {
  model.played = [];
  const first = playHomeMix(pressed("a"));
  await playHomeMix(pressed("b"));
  await first;
  const old = playHomeMix(pressed("c"));
  model.queue = {};
  await old;
  const disabled = playHomeMix(pressed("d"));
  model.enabled = false;
  await disabled;
  model.enabled = true;
  assert.deepEqual(
    model.played.map((args) => args[2]),
    [{ kind: "discoverMix", id: "b" }],
  );
});

test("only the latest failed read reports a playback error", async (t) => {
  const read = model.read;
  t.after(() => {
    model.read = read;
  });
  model.played = [];
  const reason = new Error("Library unavailable");
  model.read = () => Promise.reject(reason);
  await Promise.all([playHomeMix(pressed("a")), playHomeMix(pressed("b"))]);
  assert.deepEqual(model.played, []);
  assert.deepEqual(model.errors, [reason]);
});

test("a mix that no longer survives current exclusions never plays the stale shortcut", async () => {
  model.played = [];
  await playHomeMix(pressed("excluded"));
  assert.deepEqual(model.played, []);
});
