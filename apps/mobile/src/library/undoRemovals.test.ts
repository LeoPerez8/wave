/**
 * Undo of what a list takes away (docs/spec.md, "Undo"), through the store and the toast: recent
 * searches, Recognized songs, Disliked songs and an add to a playlist.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import * as Effect from "effect/Effect";
import type { RecognizedSong } from "@wave/core";
import { closeTestDatabase, openTestDatabase, type TestDatabase } from "@wave/client/testing";

import { loadLibraryStore } from "../../bench/fastAgain/store.ts";
import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import type { LibraryStore } from "./LibraryStore.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const harness: { store: LibraryStore["Service"] | null; errors: number; marked: unknown[] } = {
  store: null,
  errors: 0,
  marked: [],
};
Object.assign(globalThis, { __undoRemovalsTest: harness });

const effect = JSON.stringify(import.meta.resolve("effect/Effect"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));
const urls = [
  "../search/recentSearches.ts",
  "./recognizedSongs.ts",
  "./dislikeSongs.ts",
  "./dislikes.ts",
  "./playlists.ts",
  "./libraryChanges.ts",
  "../overlay/toast.ts",
].map((url) => import.meta.resolve(url));
const [searches, recognized, { removeDislike }, dislikes, playlists, changes, toast] =
  await loadWithStubs<
    [
      typeof import("../search/recentSearches.ts"),
      typeof import("./recognizedSongs.ts"),
      typeof import("./dislikeSongs.ts"),
      typeof import("./dislikes.ts"),
      typeof import("./playlists.ts"),
      typeof import("./libraryChanges.ts"),
      typeof import("../overlay/toast.ts"),
    ]
  >(urls as never, {
    ...nativeStubs(),
    ...iconStubs({ IconStarFilled: "star" }),
    ...Object.fromEntries(
      ["./LibraryStore", "@/library/LibraryStore"].map((name) => [
        name,
        stubModule(
          `export const LibraryStore = { use: (f) => f(globalThis.__undoRemovalsTest.store) };`,
        ),
      ]),
    ),
    ...Object.fromEntries(
      ["./runtime", "@/library/runtime"].map((name) => [
        name,
        stubModule(
          `import * as Effect from ${effect};
           export const appRuntime = { runPromise: (work) => Effect.runPromise(work) };`,
        ),
      ]),
    ),
    "@/lib/screenSight": stubModule(`export const useSightedStore = () => undefined;`),
    "@/localisation/localisation": stubModule(
      `import { catalogueOf } from ${core};
       export const currentLocalisation = () => ({ language: "pt-BR", strings: catalogueOf("pt-BR") });`,
    ),
    "@/log/appLog": stubModule(
      `export const appLog = () => { globalThis.__undoRemovalsTest.errors++; };`,
    ),
    "@/native/waveNative": stubModule(
      `export const WaveNative = { deletePlaylistImages: async () => {} };`,
    ),
    "@/overlay/alert": stubModule(
      `export const showError = async () => { globalThis.__undoRemovalsTest.errors++; };`,
    ),
    "@/overlay/dislikeToast": stubModule(`export const showDislikeToast = () => {};`),
    "@/playback/actions": stubModule(
      `export const skipToNext = async () => {};
       export const markQueuedPlaylistItems = (...marked) => {
         globalThis.__undoRemovalsTest.marked.push(marked);
       };`,
    ),
    "@/playback/Queue": stubModule(`export const queueState = { get: () => null };`),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#ffffff";`),
  });

const MATCHED: RecognizedSong = {
  title: "Harbor Lights",
  artist: "Night Ferry",
  album: null,
  coverUrl: null,
  isrc: null,
  releaseYear: null,
};

let db: TestDatabase;
const read = <A>(effectOf: (store: LibraryStore["Service"]) => Effect.Effect<A, unknown>): A =>
  Effect.runSync(effectOf(harness.store!));
const shownToast = () => {
  const { text, action } = toast.currentToast.get()!;
  return [text, action?.label];
};
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setImmediate(resolve));
};
const undo = async (): Promise<void> => {
  toast.runToastAction(toast.currentToast.get()!.id);
  await settle();
};
/** What the hook [use] answers now, as a screen that just opened reads it. */
const shown = async <A>(use: () => A): Promise<A> => {
  let value!: A;
  const Screen = () => {
    value = use();
    return null;
  };
  let screen!: ReturnType<typeof create>;
  await act(async () => {
    screen = create(createElement(Screen));
    await settle();
  });
  act(() => screen.unmount());
  return value;
};

beforeEach(async () => {
  db = await openTestDatabase();
  harness.errors = 0;
  harness.marked = [];
  harness.store = await loadLibraryStore(
    fileURLToPath(new URL("../../../../", import.meta.url)),
    db,
  );
  toast.currentToast.set(null);
});
afterEach(() => {
  assert.equal(harness.errors, 0);
  closeTestDatabase(db);
});

test("cleared recent searches come back in order; clearing none says nothing", async () => {
  await searches.clearRecentSearches();
  assert.equal(toast.currentToast.get(), null);
  for (const query of ["night ferry", "harbor lights"])
    read((store) => store.rememberSearch(query));
  await searches.clearRecentSearches();
  assert.deepEqual(shownToast(), ["Buscas recentes limpas", "Desfazer"]);
  assert.deepEqual(await shown(searches.useRecentSearches), []);
  await undo();
  assert.deepEqual(await shown(searches.useRecentSearches), ["harbor lights", "night ferry"]);
  assert.deepEqual(
    read((store) => store.listRecentSearches),
    ["harbor lights", "night ferry"],
  );
});

test("a removed match, and a cleared history, come back as they were", async () => {
  for (const title of ["Low Lamp", "Glass Tide", "Harbor Lights"])
    recognized.keepRecognizedMatch({ ...MATCHED, title }, null);
  await settle();
  const list = () => shown(recognized.useRecognizedSongs);
  const before = (await list())!;
  assert.equal(before.length, 3);

  await recognized.removeRecognizedSong(before[1]!.id);
  assert.deepEqual(shownToast(), ["Removida das músicas reconhecidas", "Desfazer"]);
  assert.deepEqual(await list(), [before[0], before[2]]);
  await undo();
  assert.deepEqual(await list(), before);

  await recognized.clearRecognizedSongs();
  assert.deepEqual(shownToast(), ["Histórico limpo", "Desfazer"]);
  assert.deepEqual(await list(), []);
  await undo();
  assert.deepEqual(await list(), before);
});

test("a dislike removed in Settings comes back at its date, and the taste follows it", async () => {
  const song = (key: string) => ({
    key,
    title: key,
    artists: ["Night Ferry"],
    durationMs: 200_000,
  });
  await dislikes.reloadDislikes();
  await dislikes.loadDislikes();
  await dislikes.keepDislikes([song("yt:a"), song("yt:b")]);
  const before = read((store) => store.listDislikes);
  const heard: string[] = [];
  const stops = [
    changes.onDisliked(() => heard.push("disliked")),
    changes.onUndisliked((keys) => heard.push(`removed ${keys.join(" ")}`)),
    changes.onMarksRestored(() => heard.push(`restored ${read((s) => s.listDislikes).length}`)),
  ];
  await removeDislike("yt:a");
  assert.deepEqual(shownToast(), ["Não gostei removido", "Desfazer"]);
  assert.equal(read((store) => store.listDislikes).length, 1);
  // A second tap on the same row finds nothing to remove and leaves the Undo.
  await removeDislike("yt:a");
  await undo();
  for (const stop of stops) stop();
  assert.deepEqual(
    read((store) => store.listDislikes),
    before,
  );
  assert.equal(dislikes.dislikedSongsNow().has("yt:a"), true);
  assert.deepEqual(heard, ["removed yt:a", "removed yt:a", "restored 2"]);
});

test("Undo of an add takes out its entries, and the queue stops offering to remove them", async () => {
  const listed = (title: string) => ({
    source: "unsearched" as const,
    song: { title, artists: ["Night Ferry"], album: null, durationMs: 1_000, artworkUrl: null },
  });
  const { playlistId } = await playlists.createPlaylist("Drive", [listed("Low Lamp")]);
  const entries = () =>
    read((store) => store.getPlaylist(playlistId))!.items.map((entry) => entry.itemId);
  const before = entries();
  const added = await playlists.addToPlaylist(playlistId, [
    listed("Low Lamp"),
    listed("Glass Tide"),
  ]);
  assert.equal(entries().length, 2);
  await playlists.undoAddToPlaylist(playlistId, added.itemIds);
  assert.deepEqual(entries(), before);
  assert.deepEqual(
    read((store) => store.playlistGraveyard(playlistId)),
    [],
  );
  assert.deepEqual(harness.marked, [[playlistId, added.itemIds, true]]);
});
