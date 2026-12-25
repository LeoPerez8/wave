/**
 * Undo of the songs an import replaced (docs/spec/playlists.md): files, a link still filling the
 * playlist, a playlist saved from elsewhere and importing again from YouTube Music, over the store
 * and the toast.
 */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import {
  catalogueOf,
  planLinkImport,
  type PlaylistSong,
  type YtAlbumSong,
  type YtLibraryPicker,
} from "@wave/core";
import {
  addTrack,
  closeTestDatabase,
  openTestDatabase,
  type TestDatabase,
} from "@wave/client/testing";

import { loadLibraryStore } from "../../bench/fastAgain/store.ts";
import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";
import type { LibraryStore } from "./LibraryStore.ts";

const app = {
  store: null as LibraryStore["Service"] | null,
  errors: [] as unknown[],
  files: [] as unknown[],
  /** Runs as the error alert opens, which closes once it settles. */
  alert: async () => {},
  /** Runs as the summary card opens. */
  summary: () => {},
  /** Each free turn background work waits for. */
  turn: async () => {},
  /** What YouTube Music answers for a playlist. */
  ytPlaylist: null as unknown,
  strings: catalogueOf("en"),
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __importUndo: app });
const shared = "globalThis.__importUndo";

const urls = [
  "./playlists.ts",
  "./playlistImports.ts",
  "./importPlaylists.tsx",
  "./importPlaylistLink.tsx",
  "./ytLibraryImport.ts",
  "../overlay/toast.ts",
].map((url) => import.meta.resolve(url));
const REAL =
  /^(@wave\/|react$|effect\/|@\/lib\/stepped$|@\/lib\/persistedSetting$|@\/overlay\/(toast|undoToast)$|\.\/(playlists|playlistImports|playlistImportsStore|importPlaylists|startupJobs|ytLibraryBatchStore|libraryImportResume|importIndexCache|libraryOnceScanned)$)/;
const [playlists, imports, files, links, yt, toast] = await loadWithStubs<
  [
    typeof import("./playlists.ts"),
    typeof import("./playlistImports.ts"),
    typeof import("./importPlaylists.tsx"),
    typeof import("./importPlaylistLink.tsx"),
    typeof import("./ytLibraryImport.ts"),
    typeof import("../overlay/toast.ts"),
  ]
>(urls as never, {
  ...nativeStubs(),
  ...stubImports(urls, REAL, {
    "./LibraryStore": {
      LibraryStore: `Object.assign(Effect.sync(() => ${shared}.store), { use: (f) => f(${shared}.store) })`,
    },
    "./runtime": {
      appRuntime: "{ runPromise: (work) => Effect.runPromise(work) }",
      runningScan: "() => null",
    },
    "@/lib/backgroundWork": {
      startupTurn: `() => ${shared}.turn()`,
      startupTurnEffect: `Effect.promise(() => ${shared}.turn())`,
    },
    "@/overlay/alert": {
      confirmAction: "async () => true",
      showError: `async (...error) => { ${shared}.errors.push(error); await ${shared}.alert(); }`,
    },
    "@/overlay/overlay": { presentOverlay: `async () => { ${shared}.summary(); }` },
    "@/native/waveNative": {
      WaveNative: `{ pickPlaylistFiles: async () => ${shared}.files, deletePlaylistImages: async () => {} }`,
    },
    "@/nowPlaying/leaveNowPlaying": { leaveNowPlayingFor: "(go) => go()" },
    "@/ytmusic/askYtMusic": { askYtMusic: `async () => ${shared}.ytPlaylist` },
    "./libraryOnceScanned": { libraryOnceScanned: "(_, read) => read()" },
    "./LibraryScan": { libraryVersion: "{ get: () => 1 }" },
    "react-native": { AppState: `{ currentState: "active", addEventListener: () => ({}) }` },
    "@/localisation/localisation": {
      currentLocalisation: `() => ({ language: "en", strings: ${shared}.strings })`,
    },
  }),
});

let db: TestDatabase;
let drive: number;
const read = <A>(of: (service: LibraryStore["Service"]) => Effect.Effect<A, unknown>): A =>
  Effect.runSync(of(app.store!));
const listed = (title: string): PlaylistSong => ({
  source: "unsearched",
  song: { title, artists: ["Night Ferry"], album: null, durationMs: 1_000, artworkUrl: null },
});
const items = (id = drive) => read((service) => service.getPlaylist(id))!.items;
const titles = (id = drive) =>
  items(id).map((entry) => (entry.source === "library" ? entry.track.title : entry.song.title));
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 40; turn++) await new Promise((resolve) => setImmediate(resolve));
};
const shownToast = () => toast.currentToast.get()?.text;
const undo = async (): Promise<void> => {
  toast.runToastAction(toast.currentToast.get()!.id);
  await settle();
};
const plan = (name: string, count: number) =>
  planLinkImport<YtAlbumSong, never>(
    {
      service: "spotify",
      playlist: {
        title: name,
        artworkUrl: null,
        total: count,
        truncated: false,
        songs: Array.from({ length: count }, (_, i) => ({
          title: `New ${i}`,
          artists: ["Glass Tide"],
          album: null,
          durationMs: 1_000,
        })),
      },
    },
    [],
  );

beforeEach(async () => {
  db = await openTestDatabase();
  app.store = await loadLibraryStore(fileURLToPath(new URL("../../../../", import.meta.url)), db);
  Object.assign(app, {
    errors: [],
    files: [],
    summary: () => {},
    alert: async () => {},
    turn: async () => {},
  });
  toast.currentToast.set(null);
  ({ playlistId: drive } = await playlists.createPlaylist("Drive", ["A", "B"].map(listed)));
});
afterEach(async () => {
  await settle();
  assert.deepEqual(app.errors, []);
  closeTestDatabase(db);
});

test("files replacing playlists share one Undo, shown once their summary closes", async () => {
  const { playlistId: gym } = await playlists.createPlaylist("Gym", [listed("C")]);
  const before = [items(drive), items(gym)];
  addTrack(db, { title: "Low Lamp" });
  const text = read((service) => service.trackPaths)[0]!.path;
  // Drive twice: the second file replaces what the first one gave it.
  app.files = ["Drive.m3u", "Gym.m3u", "Drive.m3u8", "Road.m3u"].map((name) => ({
    name,
    path: `/lists/${name}`,
    text,
  }));
  let under: string | undefined = "no summary";
  app.summary = () => (under = shownToast());
  await files.importPlaylists();
  assert.equal(under, undefined);
  assert.equal(shownToast(), "Songs replaced");
  assert.deepEqual([titles(drive), titles(gym)], [["Low Lamp"], ["Low Lamp"]]);
  await undo();
  assert.deepEqual([items(drive), items(gym)], before);
});

test("an import that took no song out has no Undo", async () => {
  await playlists.createPlaylist("Empty");
  const made = await files.saveImportedPlaylist("Road", [listed("C")]);
  const filled = await files.saveImportedPlaylist("Empty", [listed("C")]);
  assert.deepEqual([made.replaced, filled.replaced], [false, true]);
  assert.deepEqual([files.offerImportUndo(made), files.offerImportUndo(filled)], [false, false]);
  assert.equal(shownToast(), undefined);
});

test("Undo while a link's import fills the playlist stops it, and nothing more arrives", async () => {
  const before = items();
  const waiting: (() => void)[] = [];
  app.turn = () => new Promise((resolve) => void waiting.push(resolve));
  const free = async (): Promise<void> => {
    waiting.splice(0).forEach((resolve) => resolve());
    await settle();
  };
  await links.saveLinkImport(plan("Drive", 250));
  assert.equal(shownToast(), "Songs replaced");
  for (let turn = 0; items().length === 0 && turn < 20; turn++) await free();
  assert.equal(items().length, 100);
  await playlists.addToPlaylist(drive, [listed("By hand")]);

  await undo();
  const after = items();
  assert.deepEqual(after.slice(0, 2), before);
  assert.deepEqual(titles(), ["A", "B", "By hand"]);
  for (let turn = 0; turn < 20; turn++) await free();
  assert.deepEqual(items(), after);
  assert.deepEqual(
    read((service) => service.playlistGraveyard(drive)),
    [],
  );
});

test("Undo after a link's import is done takes all of it out", async () => {
  const before = items();
  await links.saveLinkImport(plan("Drive", 250));
  await imports.settlePlaylistImport(drive);
  assert.equal(items().length, 250);
  await undo();
  assert.deepEqual(items(), before);
});

const song = (videoId: string): YtAlbumSong => ({
  videoId,
  title: videoId,
  artists: ["Glass Tide"],
  album: "Low Lamp",
  albumId: "MPREb_lamp",
  durationMs: 1_000,
  artworkUrl: "https://lh3.googleusercontent.com/lamp",
  explicit: false,
});
const row = (playlistId: string, title: string) => ({
  playlistId,
  title,
  ticked: true,
  songCount: 1,
});

/** What YouTube Music answers for a playlist of one song. */
const READ = Result.succeed({
  title: "Source",
  author: null,
  artworkUrl: null,
  songs: [song("v1")],
  repeats: [],
  total: 1,
  truncated: false,
});
/** The picker with Drive and Gym ticked, made before as [origins] say. */
const picker = (origins: ReadonlyMap<string, number>) =>
  ({
    rows: [row("PLdrive", "Drive"), row("PLgym", "Gym")],
    origins,
    favorites: false,
  }) as unknown as YtLibraryPicker;

test("an import from YouTube Music that stops halfway offers Undo once its error alert closes", async () => {
  const before = items();
  const answer = Promise.withResolvers<unknown>();
  app.ytPlaylist = answer.promise;
  const store = app.store!;
  // Drive is emptied, then Gym can't be made.
  app.store = { ...store, createPlaylist: () => Effect.fail(new Error("full")) } as never;
  const closed = Promise.withResolvers<void>();
  app.alert = () => closed.promise;
  const importing = yt.importYtLibrary(picker(new Map([["PLdrive", drive]])), { download: false });
  await settle();
  assert.equal(app.errors.splice(0).length, 1);
  assert.deepEqual([titles(), shownToast()], [[], undefined]);
  closed.resolve();
  assert.equal(await importing, false);
  assert.equal(shownToast(), "Songs replaced");
  app.store = store;
  await undo();
  answer.resolve(READ);
  await settle();
  assert.deepEqual(items(), before);
});

test("importing again from YouTube Music offers one Undo, only when songs were taken out", async () => {
  const answer = Promise.withResolvers<unknown>();
  app.ytPlaylist = answer.promise;
  const { playlistId: gym } = await playlists.createPlaylist("Gym");
  const { playlistId: road } = await playlists.createPlaylist("Road", [listed("C")]);
  const before = [items(drive), items(road)];

  // Gym was empty already, and the first import of Drive makes a playlist of its own.
  await yt.importYtLibrary(picker(new Map([["PLgym", gym]])), { download: false });
  assert.equal(shownToast(), undefined);

  const again = new Map([
    ["PLdrive", drive],
    ["PLgym", road],
  ]);
  await yt.importYtLibrary(picker(again), { download: false });
  assert.equal(shownToast(), "Songs replaced");
  assert.deepEqual([titles(drive), titles(road)], [[], []]);
  await undo();
  assert.deepEqual([items(drive), items(road)], before);
  // The read under way answers, and gives the playlists nothing.
  answer.resolve(READ);
  // The first import's playlists still fill.
  for (let wait = 0; titles(gym).length === 0 && wait < 200; wait++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(titles(gym), ["v1"]);
  await settle();
  assert.deepEqual([items(drive), items(road)], before);
});
