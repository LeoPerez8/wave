import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

test("Health retries a miss once and counts a successful file once across runs", async (t) => {
  const boundary =
    "data:text/javascript," +
    encodeURIComponent(`
    import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
    import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
    export const appRuntime = Effect, LibraryStore = {}, AppState = {}, router = {};
    export const currentLocalisation = () => ({strings: catalogueOf("en")});
    export const soundDemand = {fix(){}};
    export const Storage = {async getItem(){return null}, removeItemSync(){}, async removeItem(){}};
    export const persistedSetting = ({read,write}) => {
      let raw = null;
      return {get:()=>read(raw),useValue:()=>read(raw),set:v=>{raw=write(v)}};
    };
    export const askForNotifications = () => {}, showToast = () => {}, appLog = () => {};
    export const WaveLibraryLookup = {addListener(){}, start(){}, progress(){}, end(){}};
    export const ytMusicEnabled = () => true;
    export const WaveYtDownloads = {
      watchSong:async id=>({lyricsBrowseId:id==="exact"?"words":null}),
      lyrics:async id=>id==="words"?"Video lyrics":null,
    };
    export const lyricsAndGenreLookupsEnabled = () => true;
    export const libraryEdited = () => {}, songsFilledIn = () => {}, toIndexedArtwork = () => {}, toIndexedTrack = () => {}, publishSavedStars = () => {}, lyricsWritten = () => {};
    export const WaveNative = {writeLyricsAndGenre:async()=>({track:null,lyrics:"tags",genre:"none",trackNumber:"none",year:"none",explicit:"none"})};
  `);
  const runner = new URL("./findLyricsAndGenre.ts", import.meta.url).href;
  const lookup = new URL("./lyricsAndGenre.ts", import.meta.url).href;
  const hooks = registerHooks({
    resolve(name, ctx, next) {
      if (ctx.parentURL === runner && name === "./lyricsAndGenre")
        return { url: lookup, shortCircuit: true };
      if (
        (ctx.parentURL === runner || ctx.parentURL === lookup) &&
        (name.startsWith("@/") ||
          name.startsWith("./") ||
          name === "expo-sqlite/kv-store" ||
          name === "react-native")
      )
        return { url: boundary, shortCircuit: true };
      return next(name, ctx);
    },
  });
  t.after(() => hooks.deregister());
  const api = (await import(runner)) as typeof import("./findLyricsAndGenre.ts");
  const song = {
    title: "Song",
    artist: "Artist",
    album: "Album",
    durationMs: 200000,
    path: "1.mp3",
    hasLyrics: false,
    genre: "Pop",
    year: 2000,
    trackNumber: 1,
    explicit: "clean",
  } as const;
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(
      ++calls === 1 || calls > 4
        ? []
        : [
            {
              trackName: "Song",
              artistName: "Artist",
              albumName: "Album",
              duration: 200,
              plainLyrics: "Words",
            },
          ],
    ),
  );
  await api.fixSongs([song], "health");
  assert.equal(calls, 2);
  assert.equal(api.useHealthFixedCount(), 1);
  await api.fixSongs([song], "health");
  await api.fixSongs([{ ...song, path: "2.mp3" }]);
  await api.fixSongs([{ ...song, path: "3.mp3" }], "health");
  assert.equal(calls, 6);
  assert.equal(api.useHealthFixedCount(), 1);
  await api.fixSongs([{ ...song, path: "4.mp3", videoId: "exact" }], "health");
  assert.equal(api.useHealthFixedCount(), 2);
});
