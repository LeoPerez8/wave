import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// The canvas's stand-ins for Wave's native modules (docs/canvas.md › Web stand-ins).

const [{ requireNativeModule }] = await loadWithStubs<[typeof import("./expoShim.ts")]>(
  [import.meta.resolve("./expoShim.ts")],
  {
    expo: stubModule(`export {};`),
    "react-native": stubModule(`export const View = "view";`),
    "./params": stubModule(`export const canvasLanguage = () => "en";`),
    "./player": stubModule(`export const createPlayer = () => ({});`),
    "./canvasDatabase": stubModule(`export const canvasDatabase = () => ({ row: () => null });`),
    "./syncMethods.json": stubModule(`export default [];`),
  },
);

interface YtMusicSearches {
  readonly searchSongs: (query: string) => Promise<unknown>;
  readonly searchVideos: (query: string) => Promise<unknown>;
  readonly searchArtists: (query: string) => Promise<unknown>;
  readonly searchAlbums: (query: string) => Promise<unknown>;
  readonly searchCommunityPlaylists: (query: string) => Promise<unknown>;
}

test("YT Music's searches answer empty results on the canvas, never null", async () => {
  const ytMusic = requireNativeModule<YtMusicSearches>("WaveYtMusic");
  const emptyPage = { songs: [], continuation: null };
  assert.deepEqual(await ytMusic.searchSongs("abba"), emptyPage);
  assert.deepEqual(await ytMusic.searchVideos("abba"), emptyPage);
  assert.deepEqual(await ytMusic.searchArtists("abba"), []);
  assert.deepEqual(await ytMusic.searchAlbums("abba"), []);
  assert.deepEqual(await ytMusic.searchCommunityPlaylists("abba"), []);
});

test("Accounts can show partial song link handling without Android", () => {
  const native = requireNativeModule<{ songLinkHandling(): unknown; songLinkOpeners(): unknown }>(
    "WaveNative",
  );
  assert.deepEqual(native.songLinkHandling(), {
    allowed: true,
    hosts: { "open.spotify.com": 1, "music.youtube.com": 0 },
  });
  assert.equal(native.songLinkOpeners(), null);
});
