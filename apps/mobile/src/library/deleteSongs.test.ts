import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  addMissingSong,
  addTrack,
  closeTestDatabase,
  openTestDatabase,
} from "@wave/client/testing";
import { catalogueOf } from "@wave/core";
import * as Effect from "effect/Effect";
import { loadLibraryStore } from "../../bench/fastAgain/store.ts";
import type { LibraryStore } from "./LibraryStore.ts";

test("removing the last solo song refreshes surviving collaborations too", async (t) => {
  const db = await openTestDatabase();
  t.after(() => closeTestDatabase(db));
  const store = await loadLibraryStore(fileURLToPath(new URL("../../../../", import.meta.url)), db);
  const solo = addMissingSong(db, { title: "Solo", artist: "A" });
  const duet = addTrack(db, { title: "Duet", artist: "A & B" });
  // Finish pruning once to resolve the fixture's credits as a scan would.
  const spare = addTrack(db, { title: "Spare", artist: "C" });
  await Effect.runPromise(store.removeSongs([spare]));
  const before = (await Effect.runPromise(store.listSongs)).find((row) => row.id === duet)!;
  assert.equal(before.artistIds.length, 2);

  // Use the SQLite store and capture the notification sent to Library watchers.
  const boundary = `data:text/javascript,${encodeURIComponent(`
    import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
    export let LibraryStore, currentLocalisation;
    export const provide = (store, strings) => {
      LibraryStore = Effect.succeed(store);
      currentLocalisation = () => ({ strings });
    };
    export const Queue = Effect.succeed({ dispatch: () => Effect.void });
    export const appRuntime = { runPromise: Effect.runPromise };
    export const WaveAccount = { session: async () => ({ status: "signedOut" }) };
    export const confirmAction = async () => true;
    export const showMessage = (_, message) => { throw new Error(message); };
    export const currentFavoriteIds = async () => new Set();
    export const starsLeftLibrary = async () => {};
    export const deleteFilesOrFailed = null;
    export const edits = [];
    export const libraryEdited = ids => edits.push(ids);
  `)}`;
  const runtime = (await import(boundary)) as {
    provide: (store: LibraryStore["Service"], strings: ReturnType<typeof catalogueOf>) => void;
    edits: (readonly number[] | undefined)[];
  };
  runtime.provide(store, catalogueOf("en"));
  const url = new URL("./deleteSongs.ts", import.meta.url).href;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (context.parentURL === url && (specifier.startsWith("./") || specifier.startsWith("@/")))
        return { url: boundary, shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  const { confirmRemoveSongs } = (await import(url)) as typeof import("./deleteSongs.ts");
  await confirmRemoveSongs([{ id: solo, title: "Solo" }]);
  const [after] = await Effect.runPromise(store.listSongs);
  assert.equal(after!.id, duet);
  assert.notEqual(after!.artistId, before.artistId);
  assert.notDeepEqual(after!.artistIds, before.artistIds);
  assert.notEqual(after!.artistSort, before.artistSort);
  assert.deepEqual(runtime.edits, [undefined]);
});
