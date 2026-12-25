/** Which imported playlists the picker marks, while a deleted one can still be undone. */
import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

const harness = {
  stored: new Map([
    ["PLroad", 1],
    ["PLgym", 2],
  ]),
  playlists: [{ id: 1 }, { id: 2 }],
  undoable: new Set<number>(),
};
Object.assign(globalThis, { __ytLibraryOriginsTest: harness });

const nothing = (...names: readonly string[]): string =>
  stubModule(names.map((name) => `export const ${name} = () => null;`).join("\n"));
const store = stubModule(
  "export const ytLibraryBatch = { get: () => null, subscribe: () => () => {} }, ytLibraryBatchPause = ytLibraryBatch;",
);

const [{ currentYtLibraryOrigins }] = await loadWithStubs<[typeof import("./ytLibraryImport.ts")]>(
  [import.meta.resolve("./ytLibraryImport.ts")],
  {
    ...nativeStubs(),
    "@/lib/timing": nothing("registerTimingBackground", "timingBackgroundChanged"),
    "@/lib/backgroundWork": nothing("startupTurn", "startupTurnEffect"),
    "@/lib/stepped": stubModule("export const namedWork = () => () => {}, runSteps = () => {};"),
    "@/lib/persistedSetting": stubModule(`
      const harness = globalThis.__ytLibraryOriginsTest;
      export const persistedSetting = () => ({
        get: () => harness.stored,
        set: (value) => { harness.stored = value; },
        subscribe: () => () => {},
      });
    `),
    "@/log/appLog": nothing("appLog"),
    "@/overlay/alert": nothing("showError"),
    "@/spotify/askSpotify": nothing("askSpotifyAccount"),
    "@/ytmusic/askYtMusic": nothing("askYtMusic"),
    "@/ytmusic/YtDownloads": nothing("runYtPlaylistDownloadAction"),
    "./libraryImportResume": nothing("resumeLibraryReads"),
    "./startupJobs": nothing("dispatchLibraryFavorites", "readImportDownloadInput"),
    "./favorites": nothing("setFavorites", "setFavoritesWithoutFile"),
    "./importIndexCache": nothing("makeImportIndexCache"),
    "./importProgress": nothing("endImportProgress", "showImportProgress"),
    "./LibraryScan": nothing("libraryVersion"),
    "./LibraryStore": nothing("LibraryStore"),
    "./playlistImports": nothing(
      "listLibrary",
      "cancelPlaylistImport",
      "settlePlaylistImport",
      "startLinkImport",
    ),
    "./playlists": stubModule(`
      const harness = globalThis.__ytLibraryOriginsTest;
      export const createPlaylist = () => null, replacePlaylistSongs = () => null, showReplaceUndo = () => {};
      export const currentPlaylists = async () => harness.playlists;
      export const undoablePlaylists = () => harness.undoable;
    `),
    "./runtime": nothing("appRuntime"),
    "./ytLibraryBatchStore": store,
  },
);

test("a deleted playlist's origin is forgotten only once Undo can't bring it back", async () => {
  harness.playlists = [{ id: 1 }];
  harness.undoable.add(2);
  assert.deepEqual([...(await currentYtLibraryOrigins())], [["PLroad", 1]]);

  // Undone: the picker marks it imported again.
  harness.playlists = [{ id: 1 }, { id: 2 }];
  harness.undoable.clear();
  assert.equal((await currentYtLibraryOrigins()).get("PLgym"), 2);

  harness.playlists = [{ id: 1 }];
  await currentYtLibraryOrigins();
  assert.deepEqual([...harness.stored], [["PLroad", 1]]);
});
