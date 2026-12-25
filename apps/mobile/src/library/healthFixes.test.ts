import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

test("Health retries a miss once and counts a successful file once across runs", async (t) => {
  const boundary =
    "data:text/javascript," +
    encodeURIComponent(`
    import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
    import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
    export const decided = {genre: null, asked: []};
    export const LibraryStore = Effect.succeed({confirmedGenre: ({path, lookUp}) => {
      decided.asked.push([path, lookUp()]);
      return Effect.succeed(decided.genre);
    }});
    export const appRuntime = Effect, AppState = {}, router = {};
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
    export const leaveNowPlayingFor = (go) => go();
    export const libraryEdited = () => {}, songsFilledIn = () => {}, toIndexedArtwork = () => {}, toIndexedTrack = () => {}, publishSavedStars = () => {}, lyricsWritten = () => {};
    export const writtenGenres = [];
    export const WaveNative = {writeLyricsAndGenre:async(path,lyrics,genre)=>{
      if(genre) writtenGenres.push(genre);
      return {track:null,lyrics:"tags",genre:genre?"tags":"none",trackNumber:"none",year:"none",explicit:"none"};
    }};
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
  const { lookUpLyricsAndGenre } = (await import(lookup)) as typeof import("./lyricsAndGenre.ts");
  const Effect = await import("effect/Effect");
  const beforeLocal = calls;
  const korn = {
    ...song,
    title: "Freak on a Leash",
    artist: "Ko\u042fn",
    genre: null,
    hasLyrics: true,
    year: 2020,
  };
  const { decided, writtenGenres } = (await import(boundary)) as {
    decided: { genre: string | null; asked: [string, boolean][] };
    writtenGenres: string[];
  };
  // A probable genre is decided as none: nothing is written, and no service is asked for one.
  await api.fixSongs([{ ...korn, path: "5.mp3" }], "health");
  assert.deepEqual(writtenGenres, []);
  decided.genre = "Nu Metal";
  await api.fixSongs([{ ...korn, path: "5.mp3" }], "health");
  assert.deepEqual(writtenGenres.splice(0), ["Nu Metal"]);
  assert.deepEqual(decided.asked.splice(0), [
    ["5.mp3", true],
    ["5.mp3", true],
  ]);
  assert.equal(calls, beforeLocal);
  const { healthGenreUpdates } = await import("@wave/client/genreClassifier");
  const tagged = { ...korn, genre: "Rock", path: "complete.mp3" };
  const updated = await healthGenreUpdates([
    tagged,
    { ...tagged, year: 2021 },
    { ...tagged, year: null },
    { ...tagged, genre: "nu metal" },
    { ...tagged, title: "Freak on a Leash (Remix)" },
  ]);
  assert.deepEqual(
    updated.map((file) => file.genreReplacement),
    ["Nu Metal", undefined, undefined, undefined, undefined],
  );
  await api.fixSongs([updated[0]!], "health");
  assert.deepEqual(writtenGenres, ["Nu Metal"]);
  assert.deepEqual(decided.asked, [], "a replaced tag is already decided");
  assert.equal(calls, beforeLocal);
  for (const album of ["Album", "Album (Deluxe)", null]) {
    const queries: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => {
      const u = new URL(url);
      if (u.pathname === "/album/1")
        return Response.json({ id: 1, genres: { data: [{ name: "Pop" }] } });
      if (u.pathname === "/album/2") return Response.json({ id: 2, release_date: "1998-05-01" });
      queries.push(u.searchParams.get("q")!);
      if (queries.length === 2 && album === null) return new Response(null, { status: 503 });
      const first = queries.length === 1;
      return Response.json({
        data: [
          {
            id: 8,
            title: "Song",
            artist: { name: "Artist" },
            duration: 200,
            album: { id: first ? 1 : 2, title: first ? "Compilation" : album },
          },
        ],
      });
    });
    const result = await Effect.runPromise(
      lookUpLyricsAndGenre(song, { ...song, hasLyrics: true, genre: null, year: null }, true),
    );
    assert.equal(result.genre, null, "Deezer's genre is only probable");
    assert.equal(result.year, album === "Album" ? 1998 : null);
    assert.deepEqual(queries, ["Artist Song", "Song Artist Album"]);
  }
});
