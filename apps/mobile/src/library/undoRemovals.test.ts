/**
 * Undo of what a list takes away (docs/spec.md, "Undo"), through the store and the toast: recent
 * searches, Recognized songs, Disliked songs, an add to a playlist, the Graveyard, a
 * playlist's image and deleted playlists.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import * as Effect from "effect/Effect";
import { sql } from "drizzle-orm";
import type { RecognizedSong } from "@wave/core";
import { closeTestDatabase, openTestDatabase, type TestDatabase } from "@wave/client/testing";

import { loadLibraryStore } from "../../bench/fastAgain/store.ts";
import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import type { LibraryStore } from "./LibraryStore.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const harness: {
  store: LibraryStore["Service"] | null;
  errors: number;
  marked: unknown[];
  /** The image files deleted. */
  images: string[];
} = {
  store: null,
  errors: 0,
  marked: [],
  images: [],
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
  // The same module again, as Wave starting anew has it: it remembers no toast.
  "./playlists.ts?restarted",
].map((url) => import.meta.resolve(url));
const [searches, recognized, { removeDislike }, dislikes, playlists, changes, toast, restarted] =
  await loadWithStubs<
    [
      typeof import("../search/recentSearches.ts"),
      typeof import("./recognizedSongs.ts"),
      typeof import("./dislikeSongs.ts"),
      typeof import("./dislikes.ts"),
      typeof import("./playlists.ts"),
      typeof import("./libraryChanges.ts"),
      typeof import("../overlay/toast.ts"),
      typeof import("./playlists.ts"),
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
      `export const WaveNative = { deletePlaylistImages: async (paths) => {
         globalThis.__undoRemovalsTest.images.push(...paths);
       } };`,
    ),
    "@/overlay/alert": stubModule(
      `export const showError = async () => { globalThis.__undoRemovalsTest.errors++; };`,
    ),
    "@/overlay/dislikeToast": stubModule(`export const showDislikeToast = () => {};`),
    "@/playback/actions": stubModule(
      `export const moveToNextSong = async () => {};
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
  harness.images = [];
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

/** The recent searches shown: a text's words, an opened artist's name. */
const recentShown = async (): Promise<string[]> =>
  (await shown(searches.useRecentSearches)).map((entry) =>
    entry.kind === "text"
      ? entry.query
      : `opened ${entry.result.kind === "artist" ? entry.result.name : entry.result.kind}`,
  );

test("cleared recent searches come back in order, opened results too; clearing none says nothing", async () => {
  await searches.clearRecentSearches();
  assert.equal(toast.currentToast.get(), null);
  searches.rememberSearch("night ferry");
  searches.rememberOpened({
    kind: "artist",
    name: "Glass Tide",
    browseId: null,
    thumbPath: null,
    artworkPath: null,
    imageUrl: null,
  });
  searches.rememberSearch("harbor lights");
  await settle();
  const all = ["harbor lights", "opened Glass Tide", "night ferry"];
  assert.deepEqual(await recentShown(), all);
  await searches.clearRecentSearches();
  assert.deepEqual(shownToast(), ["Buscas recentes limpas", "Desfazer"]);
  assert.deepEqual(await recentShown(), []);
  await undo();
  assert.deepEqual(await recentShown(), all);

  // × takes one row off at once, and says nothing.
  toast.currentToast.set(null);
  const [, opened, text] = await shown(searches.useRecentSearches);
  searches.removeRecentSearch(opened!);
  searches.removeRecentSearch(text!);
  assert.deepEqual(await recentShown(), ["harbor lights"]);
  await settle();
  assert.deepEqual(await recentShown(), ["harbor lights"]);
  assert.equal(read((store) => store.listRecentSearches).length, 1);
  assert.equal(toast.currentToast.get(), null);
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

test("songs taken out of the Graveyard, one or all, go back there with their dates", async () => {
  const listed = (title: string) => ({
    source: "unsearched" as const,
    song: { title, artists: ["Night Ferry"], album: null, durationMs: 1_000, artworkUrl: null },
  });
  const { playlistId } = await playlists.createPlaylist("Drive", ["A", "B", "C"].map(listed));
  const graveyard = () => read((store) => store.playlistGraveyard(playlistId));
  // An empty Graveyard has nothing to empty, and says nothing.
  await playlists.forgetGraveyardItems(playlistId);
  assert.equal(toast.currentToast.get(), null);

  const [a, b] = read((store) => store.getPlaylist(playlistId))!.items;
  read((store) => store.removePlaylistItems(playlistId, [a!.itemId, b!.itemId]));
  const before = graveyard();
  assert.equal(before.length, 2);
  await playlists.forgetGraveyardItems(playlistId, a!.itemId);
  assert.deepEqual(shownToast(), ["Removida do Cemitério", "Desfazer"]);
  assert.equal(graveyard().length, 1);
  await undo();
  assert.deepEqual(graveyard(), before);

  await playlists.forgetGraveyardItems(playlistId);
  assert.deepEqual(shownToast(), ["Cemitério esvaziado", "Desfazer"]);
  assert.deepEqual(graveyard(), []);
  await undo();
  assert.deepEqual(graveyard(), before);
});

/** "Drive", collaborative, and "Gym", the listener's own, each with a song and an image. */
const twoPlaylists = async () => {
  const song = {
    source: "unsearched" as const,
    song: {
      title: "Low Lamp",
      artists: ["Night Ferry"],
      album: null,
      durationMs: 1_000,
      artworkUrl: null,
    },
  };
  const make = async (name: string): Promise<number> => {
    const { playlistId } = await playlists.createPlaylist(name, [song]);
    const files = {
      path: `/${name}.jpg`,
      thumbPath: `/${name}_t.jpg`,
      originalPath: `/${name}_o.jpg`,
      framing: "{}",
    };
    read((store) => store.setPlaylistImage(playlistId, files));
    return playlistId;
  };
  const drive = await make("Drive");
  const gym = await make("Gym");
  db.run(sql`INSERT INTO collaborations (playlist_sync_id, owned, members)
    SELECT sync_id, 1, '[]' FROM playlists WHERE id = ${drive}`);
  // As a sync left them: nothing waits to go up.
  db.run(sql`UPDATE playlists SET pushed = 1`);
  return { drive, gym, both: [drive, gym] };
};
const listed = () => read((store) => store.listPlaylists).map((row) => row.name);
/** Whether "Drive"'s delete waits for the next sync. */
const driveToSend = (): boolean =>
  db.get<{ n: number }>(
    sql`SELECT count(*) AS n FROM playlists WHERE name = 'Drive' AND deleted AND NOT pushed
      AND id NOT IN (SELECT playlist_id FROM held_playlist_deletes)`,
  )!.n === 1;
const DRIVE_FILES = ["/Drive.jpg", "/Drive_t.jpg", "/Drive_o.jpg"];
const GYM_FILES = ["/Gym.jpg", "/Gym_t.jpg", "/Gym_o.jpg"];

test("deleted playlists leave with one toast, and its Undo brings all of them back whole", async () => {
  const { both } = await twoPlaylists();
  const pages = () => both.map((id) => read((store) => store.getPlaylist(id)));
  const before = pages();
  let finished = 0;
  await playlists.deletePlaylists(both, () => finished++);
  await settle();
  assert.deepEqual(shownToast(), ["2 playlists apagadas", "Desfazer"]);
  assert.deepEqual(listed(), []);
  assert.deepEqual(harness.images, []);
  await undo();
  // The toast slides away after Undo: nothing is left to confirm.
  toast.removeToast(toast.currentToast.get()!.id);
  await settle();
  assert.deepEqual(pages(), before);
  assert.equal(driveToSend(), false);
  assert.deepEqual(harness.images, []);
  assert.equal(finished, 0);
});

const ENDS: Record<string, () => void> = {
  "ends by itself, or is tapped or swiped away": () => {
    const { id } = toast.currentToast.get()!;
    toast.dismissToast(id);
    // Still sliding away: nothing is confirmed yet, and it is too late for Undo.
    assert.equal(driveToSend(), false);
    toast.runToastAction(id);
    toast.removeToast(id);
  },
  "is replaced by another toast": () => void toast.showToast("Saved Mix"),
};
for (const [how, end] of Object.entries(ENDS))
  test(`a collaborative playlist's delete is confirmed once its toast ${how}`, async () => {
    const { both } = await twoPlaylists();
    let edits = 0;
    let finished = 0;
    await playlists.deletePlaylists(both, () => finished++);
    await settle();
    assert.equal(driveToSend(), false);
    // A sync's pull while it shows, and the app priming its playlists again, confirm nothing.
    playlists.playlistsChanged();
    playlists.primePlaylists();
    await settle();
    assert.equal(driveToSend(), false);
    assert.deepEqual(harness.images, []);
    const stop = playlists.onPlaylistsEdited(() => edits++);
    end();
    await settle();
    stop();
    assert.equal(driveToSend(), true);
    // The edit that starts a sync, once.
    assert.equal(edits, 1);
    assert.equal(finished, 1);
    assert.deepEqual(listed(), []);
    assert.deepEqual(harness.images.toSorted(), [...DRIVE_FILES, ...GYM_FILES].toSorted());
  });

test("a second delete's toast confirms the first and keeps its own Undo", async () => {
  const { drive, gym } = await twoPlaylists();
  await playlists.deletePlaylists([drive]);
  await playlists.deletePlaylists([gym]);
  await settle();
  assert.equal(driveToSend(), true);
  assert.deepEqual(harness.images.toSorted(), DRIVE_FILES.toSorted());
  assert.deepEqual(shownToast(), ["Playlist apagada", "Desfazer"]);
  await undo();
  assert.deepEqual(listed(), ["Gym"]);
  assert.equal(read((store) => store.getPlaylist(gym))?.playlist.hasImage, true);
});

test("Undo tapped just before the toast goes brings the playlist back", async () => {
  const { drive } = await twoPlaylists();
  await playlists.deletePlaylists([drive]);
  const { id } = toast.currentToast.get()!;
  // The tap, and another toast taking its place in the same turn.
  toast.runToastAction(id);
  void toast.showToast("Saved Mix");
  await settle();
  assert.deepEqual(listed(), ["Drive", "Gym"]);
  assert.equal(driveToSend(), false);
});

test("Wave closed with the toast showing: the next start confirms the delete, once", async () => {
  const { drive } = await twoPlaylists();
  await playlists.deletePlaylists([drive]);
  await settle();
  let edits = 0;
  const stop = restarted.onPlaylistsEdited(() => edits++);
  restarted.primePlaylists();
  await settle();
  assert.equal(driveToSend(), true);
  assert.equal(edits, 1);
  assert.deepEqual(harness.images.toSorted(), DRIVE_FILES.toSorted());
  restarted.primePlaylists();
  await settle();
  stop();
  assert.equal(edits, 1);
  assert.deepEqual(listed(), ["Gym"]);
});

/** Whether the playlist [id] shows an image of its own. */
const hasImage = (id: number) => read((store) => store.getPlaylist(id))?.playlist.hasImage;

test("a removed image comes back with Undo, and its files go only once its toast has", async () => {
  const { gym } = await twoPlaylists();
  const original = () => read((store) => store.playlistImageOriginal(gym));
  const before = original();
  await playlists.removePlaylistImage(gym);
  assert.deepEqual(shownToast(), ["Imagem removida", "Desfazer"]);
  assert.equal(hasImage(gym), false);
  // Other edits tidy images meanwhile.
  playlists.playlistsChanged();
  await settle();
  assert.deepEqual(harness.images, []);
  await undo();
  assert.equal(hasImage(gym), true);
  assert.deepEqual(original(), before);
  assert.deepEqual(harness.images, []);

  await playlists.removePlaylistImage(gym);
  // Without an image there is nothing to remove, and the first toast stays.
  await playlists.removePlaylistImage(gym);
  void toast.showToast("Saved Mix");
  await settle();
  assert.deepEqual(harness.images, GYM_FILES);
  assert.equal(hasImage(gym), false);
});

test("an image removed, then its playlist: neither Undo nor the next start leaves a file", async () => {
  const { gym, drive } = await twoPlaylists();
  await playlists.removePlaylistImage(gym);
  await playlists.deletePlaylists([gym]);
  await settle();
  assert.deepEqual(harness.images, GYM_FILES);
  await undo();
  assert.equal(hasImage(gym), false);

  // Wave closes with the toast showing.
  harness.images = [];
  await playlists.removePlaylistImage(drive);
  await settle();
  assert.deepEqual(harness.images, []);
  restarted.primePlaylists();
  await settle();
  assert.deepEqual(harness.images, DRIVE_FILES);
});
