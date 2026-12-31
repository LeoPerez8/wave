/** What the upkeep's linking of playlist entries tells the app: merged songs, even when it fails. */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const boundary = `data:text/javascript,${encodeURIComponent(`
  import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
  import * as Context from ${JSON.stringify(import.meta.resolve("effect/Context"))};
  export const told = [];
  export class LibraryStore extends Context.Service()("test/LibraryStore") {}
  let store;
  export const withSteps = (steps) => {
    told.length = 0;
    store = {
      startupUpkeep: Effect.void,
      keyFollowArtists: () => Effect.void,
      keyPlaylistMatchTitles: () => Effect.void,
      playlistItemSongsSteps: (merged) => Effect.sync(() => steps(merged)),
    };
  };
  export const freeTurn = async () => {};
  export const freeTurnEffect = Effect.void;
  export const settledTurnEffect = Effect.sync(() => { told.push("settled"); });
  export let finished;
  export const namedAsyncWork = (_name, run) => (finished = run());
  export const namedWork = () => (effect) => effect;
  export const runSteps = (steps) => Effect.sync(() => { while (!steps.next().done); });
  export const appLog = (level) => told.push(level);
  export const playlistsChanged = () => told.push("playlists");
  export const reloadFavorites = () => told.push("favorites");
  export const rereadPlays = async () => { told.push("plays"); };
  export const appRuntime = {
    runPromiseExit: (effect) => Effect.runPromiseExit(Effect.provideService(effect, LibraryStore, store)),
  };
`)}`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const ours = context.parentURL?.endsWith("/libraryUpkeep.ts") === true;
    if (ours && (specifier.startsWith("@/") || specifier.startsWith("./")))
      return { url: boundary, shortCircuit: true };
    return next(specifier, context);
  },
});
const { runLibraryUpkeep } = await import("./libraryUpkeep.ts");
const io = await import(boundary);
hooks.deregister();

const told = async (
  steps: (merged: () => void) => Generator<void, void>,
): Promise<readonly string[]> => {
  io.withSteps(steps);
  runLibraryUpkeep();
  await io.finished;
  await Promise.resolve();
  return io.told;
};

test("linking entries waits for the screen, and says nothing when no songs merged", async () => {
  assert.deepEqual(
    await told(function* () {
      yield;
    }),
    ["settled"],
  );
});

test("songs merged re-read playlists, favorites and plays once, a later step failing or not", async () => {
  const merging = function* (merged: () => void) {
    merged();
    yield;
    merged();
    yield;
  };
  assert.deepEqual(await told(merging), ["settled", "playlists", "favorites", "plays"]);
  assert.deepEqual(
    await told(function* (merged) {
      yield* merging(merged);
      throw new Error("disk full");
    }),
    ["settled", "playlists", "favorites", "plays", "warn"],
  );
});
