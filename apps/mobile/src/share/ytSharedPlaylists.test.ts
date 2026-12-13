import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

import * as Effect from "effect/Effect";

import { stubModule } from "../perf/reactCompilerBuilds.ts";

/**
 * Export to YT Music's Favorites (`likeFavoritesOnYtMusic`): the Favorites
 * list read from the Library, each song's video id found as Share finds it,
 * and each liked on the signed-in account. The Library, this phone's
 * storage and YT Music are stubbed through `globalThis.favoritesTest`.
 */
interface FavoritesTest {
  /** The Favorites list as the store reads it, newest star first. */
  favorites: unknown[];
  /** The video id each Library song was downloaded from, by track id. */
  videoIds: Map<number, string>;
  /** This phone's key-value storage (`expo-sqlite/kv-store`). */
  storage: Map<string, string>;
  /** What a Songs search answers, by title; absent means it got no answer. */
  searches: Map<string, { videoId: string; title: string; artists: string[] }[]>;
  /** A video whose like is refused, as an expired session's would be. */
  refusing: string | null;
  readonly calls: string[];
  readonly runPromise: typeof Effect.runPromise;
  readonly Effect: typeof Effect;
}
const shared: FavoritesTest = {
  favorites: [],
  videoIds: new Map(),
  storage: new Map(),
  searches: new Map(),
  refusing: null,
  calls: [],
  runPromise: Effect.runPromise,
  Effect,
};
Object.assign(globalThis, { favoritesTest: shared });

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const stubs: Record<string, string> = {
  "@wave/client": stubModule(""),
  // The real match memory, kept in the stubbed storage below.
  "@/ytmusic/ytMatchMemory": new URL("../ytmusic/ytMatchMemory.ts", import.meta.url).href,
  "expo-sqlite/kv-store": stubModule(`
    const t = globalThis.favoritesTest;
    export const Storage = {
      getItem: async (key) => t.storage.get(key) ?? null,
      setItem: async (key, value) => { t.storage.set(key, value); },
      multiGet: async (keys) => keys.map((key) => [key, t.storage.get(key) ?? null]),
    };
  `),
  "@/library/LibraryStore": stubModule(`
    const t = globalThis.favoritesTest;
    const { Effect } = t;
    const store = {
      get listFavoriteEntries() { return Effect.sync(() => t.favorites); },
      videoIds: (ids) =>
        Effect.sync(() => new Map(ids.flatMap((id) => t.videoIds.has(id) ? [[id, t.videoIds.get(id)]] : []))),
    };
    export const LibraryStore = { use: (use) => use(store) };
  `),
  "@/library/runtime": stubModule(`
    export const appRuntime = { runPromise: (effect) => globalThis.favoritesTest.runPromise(effect) };
  `),
  "@/library/unsearchedEntries": stubModule(`
    export const settleUnsearchedSong = async () => ({ kind: "notFound" });
  `),
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${core};
    export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });
  `),
  "@/ytmusic/YtMusic": stubModule(`
    export class YtLibraryError extends Error {
      constructor(reason) { super(reason); this.reason = reason; }
    }
  `),
  "@/ytmusic/askYtMusic": stubModule(`
    import { YtLibraryError } from "@/ytmusic/YtMusic";
    const t = globalThis.favoritesTest;
    const { Effect } = t;
    const ytMusic = {
      like: (videoId) =>
        videoId === t.refusing
          ? Effect.fail(new YtLibraryError("signedOut"))
          : Effect.sync(() => { t.calls.push("like " + videoId); }),
    };
    export const askYtMusic = (use) => t.runPromise(Effect.result(use(ytMusic)));
    export const searchRecordingInTurn = async (asker, song) => {
      t.calls.push("search " + song.title);
      const results = t.searches.get(song.title);
      if (results === undefined) return { ok: false, reason: "failed" };
      return {
        ok: true,
        songs: results.map((result) => ({
          album: null, durationMs: song.durationMs, artworkUrl: null, explicit: false, ...result,
        })),
      };
    };
  `),
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    const stub = stubs[specifier];
    if (stub !== undefined) return { url: stub, shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

const { likeFavoritesOnYtMusic, ytMusicFailureMessage } = await import("./ytSharedPlaylists.ts");

/** A starred Library song. */
const librarySong = (id: number, title: string, starredAt: number) => ({
  source: "library",
  track: { id, title, artist: "Artist", album: "Album", durationMs: 200_000, starredAt },
});

/** A YT Music song starred without a file. */
const streamSong = (videoId: string, title: string, starredAt: number) => ({
  source: "stream",
  song: { videoId, title, artists: ["Artist"], album: null, durationMs: 200_000 },
  favoriteId: `yt:${videoId}`,
  starredAt,
});

const progressOf = () => {
  const seen: string[] = [];
  return { seen, progress: (done: number, total: number) => seen.push(`${done}/${total}`) };
};

beforeEach(() => {
  shared.favorites = [];
  shared.videoIds = new Map();
  shared.storage = new Map();
  shared.searches = new Map();
  shared.refusing = null;
  shared.calls.length = 0;
});

test("likes every favorite on YT Music, oldest star first, Library songs and songs without a file alike", async () => {
  shared.favorites = [
    librarySong(3, "Searched", 30),
    streamSong("stream-video", "Streamed", 20),
    librarySong(1, "Downloaded", 10),
  ];
  shared.videoIds.set(1, "downloaded-video");
  shared.searches.set("Searched", [
    { videoId: "searched-video", title: "Searched", artists: ["Artist"] },
  ]);
  const { seen, progress } = progressOf();
  const songs = await likeFavoritesOnYtMusic(progress);
  assert.deepEqual(shared.calls, [
    "like downloaded-video",
    "like stream-video",
    "search Searched",
    "like searched-video",
  ]);
  assert.deepEqual(songs, {
    ids: ["downloaded-video", "stream-video", "searched-video"],
    found: 3,
    total: 3,
  });
  assert.deepEqual(seen, ["0/3", "1/3", "2/3", "3/3"]);
});

test("a favorite found by search is remembered, so exporting again likes it without searching", async () => {
  shared.favorites = [librarySong(7, "Searched", 10)];
  shared.searches.set("Searched", [
    { videoId: "searched-video", title: "Searched", artists: ["Artist"] },
  ]);
  await likeFavoritesOnYtMusic(() => {});
  shared.calls.length = 0;
  shared.searches.clear();
  const again = await likeFavoritesOnYtMusic(() => {});
  assert.deepEqual(shared.calls, ["like searched-video"]);
  assert.deepEqual(again, { ids: ["searched-video"], found: 1, total: 1 });
});

test("a favorite YT Music has no recording of isn't liked but still counts as looked for", async () => {
  shared.favorites = [librarySong(2, "Obscure", 20), librarySong(1, "Downloaded", 10)];
  shared.videoIds.set(1, "downloaded-video");
  shared.searches.set("Obscure", [
    { videoId: "other", title: "Something else", artists: ["Other"] },
  ]);
  const songs = await likeFavoritesOnYtMusic(() => {});
  assert.deepEqual(shared.calls, ["like downloaded-video", "search Obscure"]);
  assert.deepEqual(songs, { ids: ["downloaded-video"], found: 1, total: 2 });
});

test("a refused like stops the export with Share's message, leaving later favorites unliked", async () => {
  shared.favorites = [streamSong("later", "Later", 20), streamSong("first", "First", 10)];
  shared.refusing = "first";
  const error = await likeFavoritesOnYtMusic(() => {}).then(
    () => assert.fail("The export must stop on a refused like"),
    (reason: unknown) => reason,
  );
  assert.deepEqual(shared.calls, []);
  assert.match(ytMusicFailureMessage(error), /sign/i);
});

test("a search without an answer stops the export rather than leave the song out", async () => {
  shared.favorites = [streamSong("later", "Later", 20), librarySong(1, "Unanswered", 10)];
  const error = await likeFavoritesOnYtMusic(() => {}).then(
    () => assert.fail("The export must stop on an unanswered search"),
    (reason: unknown) => reason,
  );
  assert.deepEqual(shared.calls, ["search Unanswered"]);
  assert.notEqual(ytMusicFailureMessage(error), (error as Error).message);
});
