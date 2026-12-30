import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const harness = {
  context: null as unknown,
  filling: null as unknown,
  calls: [] as string[],
};
Object.assign(globalThis, { __playInTurn: harness });
const shared = "globalThis.__playInTurn";

const [{ playInTurn }] = await loadWithStubs<[typeof import("./playNewReleases.ts")]>(
  [import.meta.resolve("./playNewReleases.ts")],
  {
    "@wave/client": stubModule(`export const songHasFile = () => true;`),
    "@/lib/backgroundWork": stubModule(`export const freeTurn = async () => {};`),
    "@/library/LibraryStore": stubModule(`export const LibraryStore = {};`),
    "@/library/runtime": stubModule(`export const appRuntime = {};`),
    "@/playback/actions": stubModule(`
      const ids = (songs) => songs.map((s) => s.song.videoId).join();
      export const playDiscoverSongs = async (songs, _start, context) => {
        ${shared}.context = context;
        ${shared}.calls.push("play " + ids(songs));
      };
      export const appendDiscoverSongs = async (songs) => {
        ${shared}.calls.push("append " + ids(songs));
      };`),
    "@/playback/fillingPlay": stubModule(`export const fillingPlay = {
      get: () => ${shared}.filling, set: (next) => { ${shared}.filling = next; } };`),
    "@/playback/Queue": stubModule(
      `export const queueState = { get: () => ({ context: ${shared}.context }) };`,
    ),
    "@/settings/followedArtists": stubModule(`export const followedArtistsEnabled = () => true;`),
    "@/settings/ytMusic": stubModule(`export const ytMusicEnabled = () => true;`),
    "@/ytmusic/askYtMusic": stubModule(`export const askYtMusic = async () => null;`),
    "@/ytmusic/searchAllowance": stubModule(`export const withSearchTurn = () => {};`),
    "@/ytmusic/YtMusic": stubModule(`export class YtMusicError {}`),
  },
);

const songs = (videoId: string) => [{ source: "stream", song: { videoId } }] as never;
const mix = () => ({ kind: "discoverMix", id: "followed-artists" }) as const;

test("the first songs read play at once and the rest join the queue as they're read", async () => {
  harness.calls = [];
  let second!: (read: never) => void;
  const playing = playInTurn(
    [async () => null, async () => songs("a"), () => new Promise((resolve) => (second = resolve))],
    mix(),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(harness.calls, ["play a"]);
  second(songs("b"));
  assert.equal(await playing, true);
  assert.deepEqual(harness.calls, ["play a", "append b"]);
  assert.equal(harness.filling, null);
});

test("playing the same mix again stops the first play from adding to the new queue", async () => {
  harness.calls = [];
  let late!: (read: never) => void;
  const first = playInTurn(
    [async () => songs("a"), () => new Promise((resolve) => (late = resolve))],
    mix(),
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await playInTurn([async () => songs("a")], mix()), true);
  late(songs("b"));
  assert.equal(await first, true, "a play taken over is no failure");
  assert.deepEqual(harness.calls, ["play a", "play a"]);
});

test("a play with nothing to play says so", async () => {
  assert.equal(await playInTurn([async () => null], mix()), false);
});
