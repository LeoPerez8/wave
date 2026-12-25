/** A deleted playlist's pin: kept while Undo is offered, back with it, gone after it. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

const harness = {
  stored: new Map<string, string>(),
  live: [1, 2, 3],
  /** The delete's toast: Undo, then its end. */
  toast: { undo: () => {}, end: () => {} },
};
Object.assign(globalThis, { __pinnedPlaylistsTest: harness });

const nothing = (...names: readonly string[]): string =>
  stubModule(names.map((name) => `export const ${name} = () => null;`).join("\n"));

const load = (start: string) =>
  loadWithStubs<[typeof import("./playlists.ts"), typeof import("./playlistOrder.ts")]>(
    [
      `${import.meta.resolve("./playlists.ts")}?${start}`,
      import.meta.resolve("./playlistOrder.ts"),
    ],
    {
      ...nativeStubs(),
      "@/lib/persistedSetting": stubModule(`
        const { stored } = globalThis.__pinnedPlaylistsTest;
        export const persistedSetting = ({ key, read, write }) => ({
          get: () => (read === undefined ? null : read(stored.get(key) ?? null)),
          set: (value) => {
            const kept = write(value);
            if (kept === null) stored.delete(key);
            else stored.set(key, kept);
          },
        });
      `),
      "@/localisation/localisation": stubModule(
        `export const currentLocalisation = () => ({ strings: {
          playbackText: { undo: "" },
          playlists: { playlistsDeleted: () => "", couldntRestorePlaylists: () => "" } } });`,
      ),
      "@/native/waveNative": stubModule(
        "export const WaveNative = { deletePlaylistImages: async () => {} };",
      ),
      "@/overlay/alert": nothing("showError"),
      "./toast": stubModule(`
        const harness = globalThis.__pinnedPlaylistsTest;
        export const currentToast = null;
        export const showToast = (text, { run }) =>
          new Promise((end) => { harness.toast = { undo: run, end }; });
      `),
      "@/playback/actions": nothing("markQueuedPlaylistItems"),
      "./libraryChanges": nothing("publishLibraryChange"),
      "./LibraryStore": stubModule(`
        import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
        const harness = globalThis.__pinnedPlaylistsTest;
        const store = {
          listPlaylists: Effect.sync(() => harness.live.map((id) => ({ id }))),
          deletePlaylists: (ids) => Effect.sync(() => {
            harness.live = harness.live.filter((id) => !ids.includes(id));
            return { deleted: ids, held: [] };
          }),
          undoPlaylistsDeletion: ({ deleted }) => Effect.sync(() => { harness.live.push(...deleted); }),
          confirmHeldDeletes: () => Effect.succeed([]),
          takeDeletedPlaylistImages: () => Effect.succeed([]),
          takeRemovedPlaylistImages: () => Effect.succeed([]),
        };
        export const LibraryStore = Object.assign(Effect.succeed(store), { use: (run) => run(store) });
      `),
      "./runtime": stubModule(`
        import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
        export const appRuntime = { runPromise: (effect) => Effect.runPromise(effect) };
      `),
    },
  );

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

const [playlists, { pinnedPlaylists, setPlaylistPinned }] = await load("first");

test("a deleted playlist's pin waits for its Undo, comes back with it and goes after it", async () => {
  setPlaylistPinned(2, true);
  setPlaylistPinned(3, true);

  await playlists.deletePlaylists([2]);
  await settled();
  assert.deepEqual(pinnedPlaylists.get(), [2, 3], "Undo is still offered");
  harness.toast.undo();
  harness.toast.end();
  await settled();
  assert.deepEqual(harness.live, [1, 3, 2]);
  assert.deepEqual(pinnedPlaylists.get(), [2, 3]);

  await playlists.deletePlaylists([2]);
  await settled();
  harness.toast.end();
  await settled();
  assert.deepEqual(pinnedPlaylists.get(), [3]);
});

test("a playlist deleted on another phone takes its pin", async () => {
  harness.live = [1, 2];
  playlists.playlistsChanged([3]);
  await settled();
  assert.deepEqual(pinnedPlaylists.get(), []);
});

test("Wave closed on the toast confirms the delete: the next start drops the pin", async () => {
  setPlaylistPinned(1, true);
  setPlaylistPinned(2, true);
  await playlists.deletePlaylists([1]);
  await settled();
  assert.deepEqual(pinnedPlaylists.get(), [1, 2]);
  const [restarted] = await load("second");
  restarted.primePlaylists();
  await settled();
  assert.deepEqual(pinnedPlaylists.get(), [2]);
});
