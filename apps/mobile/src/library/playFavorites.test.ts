import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

const app = {
  results: {} as Record<string, unknown>,
  sort: { key: "title", direction: "asc" } as unknown,
  notice: null as string | null,
  played: [] as unknown[],
  toasts: [] as string[],
};
Object.assign(globalThis, { __playFavorites: app });
const a = "globalThis.__playFavorites";
const url = import.meta.resolve("./playFavorites.ts");
const [{ shuffleAllFavorites }] = await loadWithStubs<[typeof import("./playFavorites.ts")]>(
  [url],
  stubImports([url], /^@wave\/core$/, {
    "@wave/client": { songHasFile: "(song) => song.path !== null" },
    "@/overlay/toast": { showToast: `(text) => ${a}.toasts.push(text)` },
    "@/playback/actions": {
      playPlaylist: `async (entries, start, context, options) => {
        ${a}.played.push([entries.map((e) => e.track?.title ?? e.song.title), start, context.kind, options]);
        return ${a}.notice;
      }`,
    },
    "./hooks": { favoriteEntriesQuery: `"entries"`, favoritePlaysQuery: `"plays"` },
    "./sharedQueries": { libraryQueryResult: `async (query) => ${a}.results[query]` },
    "./songSort": { settingSongSortNow: `() => ${a}.sort` },
  }),
);

const song = (id: number, title: string, path: string | null = `/${id}.mp3`) => ({
  source: "library",
  track: { id, title, artist: "Someone", album: "", path, favoritedAt: id, addedAt: id },
});
beforeEach(() => {
  Object.assign(app, { results: {}, notice: null });
  app.played.length = app.toasts.length = 0;
});

test("shuffles the favorites as the page's Shuffle does, in the page's sort", async () => {
  app.results = { entries: [song(1, "Beta"), song(2, "Alpha", null)] };
  assert.equal(await shuffleAllFavorites(), true);
  assert.deepEqual(app.played, [[["Alpha", "Beta"], undefined, "favorites", { shuffle: true }]]);
});

test("says when nothing was there to play: no favorite, none on this phone, or none available", async () => {
  assert.equal(await shuffleAllFavorites(), false);
  app.results = { entries: [] };
  assert.equal(await shuffleAllFavorites(), false);
  app.results = { entries: [song(1, "Alpha", null)] };
  assert.equal(await shuffleAllFavorites(), false);
  assert.deepEqual(app.toasts, []);
  app.results = { entries: [song(1, "Alpha")] };
  app.notice = "YT Music is off";
  assert.equal(await shuffleAllFavorites(), false);
  assert.deepEqual(app.toasts, ["YT Music is off"]);
});
