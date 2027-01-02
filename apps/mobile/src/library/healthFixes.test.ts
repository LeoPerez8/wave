import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

test("Health retries a miss once and counts a successful file once across runs", async (t) => {
  const boundary =
    "data:text/javascript," +
    encodeURIComponent(`
    import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
    import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
    export const decided = {genre: null, down: false, edited: [], asked: []};
    import * as Result from ${JSON.stringify(import.meta.resolve("effect/Result"))};
    export const known = {years: [], alone: true, albums: [], songs: [], down: false, searched: []};
    export const askYtMusic = async (use) => use({searchAlbums: (query) => {
      known.searched.push(query);
      return known.down ? Result.fail(new Error("offline")) : Result.succeed(known.albums);
    }, searchSongs: (query) => {
      known.searched.push(query);
      return Result.succeed({songs: known.songs, continuation: null});
    }});
    export const withSearchTurn = (_asker, _query, answer) => answer;
    export const kept = [], failed = [];
    export const markState = {marks: new Set()};
    export const healthMarks = {get: () => markState.marks, set: (next) => { markState.marks = next; return true; }};
    export const healthRows = new Map();
    export const LibraryStore = Effect.succeed({keepFixAttempts: ({path, attempts}) => Effect.sync(() => {
      kept.push([path, attempts[0].rules, ...attempts.map(({problem}) => problem)]);
    }), keepFailedFix: ({path, problems}) => Effect.sync(() => {
      failed.push([path, ...problems]);
    }), libraryHealthSongsWithIds: (ids) => Effect.sync(() => ids.flatMap((id) => healthRows.has(id) ? [{...healthRows.get(id)}] : [])), albumMates: () => Effect.succeed({years: known.years, alone: known.alone}), confirmedGenre: ({path, lookUp, edited}) => {
      decided.asked.push([path, lookUp()]);
      edited({trackIds: decided.edited, videoIds: decided.edited.map(String)});
      return Effect.succeed(decided.down ? {ok: false} : {ok: true, value: decided.genre});
    }});
    export const announced = [];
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
      watchSong:async id=>({albumId:id==="placed"?"page":null,lyricsBrowseId:id==="exact"?"words":null}),
      lyrics:async id=>id==="words"?"Video lyrics":null,
    };
    export const readYtAlbum = async () => ({
      title:"Album",artists:["Artist"],year:1999,artworkUrl:null,
      tracks:[{videoId:"placed",title:"Song",trackNumber:7,discNumber:null,durationMs:200000}],
    });
    export const places = [];
    export const lyricsAndGenreLookupsEnabled = () => true;
    export const leaveNowPlayingFor = (go) => go();
    export const libraryEdited = (ids) => { if (ids) announced.push(ids); }, streamedGenresEdited = () => announced.push("streams"), songsFilledIn = () => {}, toIndexedArtwork = () => {}, toIndexedTrack = () => {}, publishSavedStars = () => {}, lyricsWritten = () => {};
    export const writtenGenres = [], written = [];
    export const WaveNative = {writeLyricsAndGenre:async(path,lyrics,genre,track,disc,year,advisory,release)=>{
      if(track||year) places.push(release ? [track,year,release.album,release.albumArtist] : [track,year]);
      if(genre) writtenGenres.push(genre);
      written.push({path, lyrics, genre, track, year, release});
      if(path === "marked.mp3" && track) {
        const row = healthRows.get(7);
        if(row) row.recordingKey = "new-key";
      }
      return {track:null,lyrics:"tags",genre:genre?"tags":"none",trackNumber:path === "marked.mp3" && track ? "tags" : "none",year:"none",explicit:"none"};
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
  const heard: [string, readonly string[]][] = [];
  t.after(api.onSongLookedUp((path, lost) => heard.push([path, lost])));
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
  const { announced, decided, writtenGenres } = (await import(boundary)) as {
    announced: (number[] | "streams")[];
    decided: { genre: string | null; down: boolean; edited: number[]; asked: [string, boolean][] };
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
  // The genre lists hear the songs and streams the decision changed.
  assert.deepEqual(announced, []);
  decided.edited = [5, 9];
  await api.fixSongs([{ ...korn, path: "6.mp3" }], "health");
  assert.deepEqual(announced, [[5, 9], "streams"]);
  decided.edited = [];
  writtenGenres.length = 0;
  // No source of the genre answered: the lookup failed, it isn't "not found".
  decided.down = true;
  const files = ["7.mp3", "8.mp3", "9.mp3", "10.mp3"].map((path) => ({ ...korn, path }));
  const { fixEachSong } = (await import(lookup)) as typeof import("./lyricsAndGenre.ts");
  const outcomes: unknown[] = [];
  const run = fixEachSong(files, (_song, outcome) => outcomes.push(outcome));
  const ended = await Effect.runPromise(run as unknown as Parameters<typeof Effect.runPromise>[0]);
  assert.equal(ended, "unreachable");
  assert.equal(outcomes.length, 3);
  decided.down = false;
  decided.asked.length = 0;
  const replaced = { ...korn, genre: "Rock", genreReplacement: "Nu Metal", path: "complete.mp3" };
  await api.fixSongs([replaced], "health");
  assert.deepEqual(writtenGenres, ["Nu Metal"]);
  {
    // Asked for during a run, it is written whether its song is done, under way or still waiting.
    const service = t.mock.method(globalThis, "fetch");
    const asked: string[] = [];
    const held = Promise.withResolvers<void>();
    const reached = Promise.withResolvers<void>();
    service.mock.mockImplementation(async (url) => {
      const title = ["Done", "Held", "Waits"].find((name) => String(url).includes(name)) ?? "";
      if (asked.at(-1) !== title) asked.push(title);
      if (title === "Held") {
        reached.resolve();
        await held.promise;
      }
      return Response.json([]);
    });
    const rows = ["Done", "Held", "Waits"].map((title) => ({
      ...song,
      title,
      genre: "Rock",
      path: `${title}.mp3`,
    }));
    writtenGenres.length = 0;
    const settled: [string, readonly string[] | undefined][] = [];
    const stop = api.onSongLookedUp((path, _lost, problems) => settled.push([path, problems]));
    const going = api.fixSongs(rows.slice(0, 2), "health");
    await reached.promise;
    const menu = api.fixSongs(rows.slice(2));
    const offered = rows.map((row) => ({ ...row, genreReplacement: row.title }));
    await api.fixSongs(offered, "health");
    await api.fixSongs(offered, "health");
    held.resolve();
    await Promise.all([going, menu]);
    stop();
    assert.deepEqual(writtenGenres, ["Waits", "Done", "Held"]);
    assert.deepEqual(asked, ["Done", "Held", "Waits"], "no lyrics are asked for again");
    const others = ["cover", "lyrics", "place"];
    assert.deepEqual(
      settled.map(([path, problems]) => [path, problems?.toSorted()]),
      [
        ["Done.mp3", ["cover", "genre", "lyrics", "place"]],
        ["Held.mp3", others],
        ["Waits.mp3", ["cover", "genre", "lyrics", "place"]],
        ["Done.mp3", ["genre"]],
        ["Held.mp3", ["genre"]],
      ],
    );
    service.mock.restore();
  }
  assert.deepEqual(decided.asked, [], "a replaced tag is already decided");
  assert.equal(calls, beforeLocal);
  for (const album of ["Album", "Album (Deluxe)", "Other", null]) {
    const queries: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string) => {
      const u = new URL(url);
      if (u.pathname === "/album/1")
        return Response.json({ id: 1, genres: { data: [{ name: "Pop" }] } });
      if (u.pathname === "/album/2") return Response.json({ id: 2, release_date: "1998-05-01" });
      if (u.pathname === "/album/2/tracks")
        return Response.json({
          data: [
            { id: 8, title: "Song", artist: { name: "Artist" }, duration: 200, track_position: 5 },
          ],
        });
      queries.push(u.searchParams.get("q")!);
      if (u.pathname === "/search/album" && album !== null)
        return Response.json({ data: [{ id: 2, title: album }] });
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
      lookUpLyricsAndGenre(
        song,
        { ...song, hasLyrics: true, genre: null, year: null, trackNumber: null },
        true,
      ),
    );
    assert.equal(result.genre, null, "Deezer's genre is never taken");
    // Matched on another release, it is looked for on its own album, whichever edition.
    assert.deepEqual(queries, ["Artist Song", "Artist Album"]);
    assert.equal(result.trackNumber, album?.startsWith("Album") ? 5 : null);
    assert.equal(result.year, null, "Deezer may date the reissue");
  }
  // A file downloaded from YouTube Music takes its place from its own video's album: no search.
  const { places } = (await import(boundary)) as unknown as { places: unknown[] };
  const unasked = t.mock.method(globalThis, "fetch", async () => Response.json({}));
  const complete = { ...song, hasLyrics: true, trackNumber: null };
  await api.fixSongs([{ ...complete, path: "yt.mp3", videoId: "placed" }]);
  await api.fixSongs([{ ...complete, path: "yt2.mp3", videoId: "placed", year: null }]);
  assert.deepEqual(places, [
    [7, null],
    [7, 1999],
  ]);
  assert.equal(unasked.mock.callCount(), 0);
  // LRCLIB down doesn't lose the place.
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  const placed = { ...song, trackNumber: null, path: "yt3.mp3", videoId: "placed" };
  await api.fixSongs([placed]);
  assert.deepEqual(places.at(-1), [7, null]);
  assert.deepEqual(heard.at(-1), ["yt3.mp3", ["lyrics"]]);
  assert.equal(places.length, 3);
  // The album's other songs give its year; Library Health searches for the album for the rest.
  const { known } = (await import(boundary)) as unknown as {
    known: {
      years: number[];
      alone: boolean;
      songs: unknown[];
      albums: unknown[];
      down: boolean;
      searched: string[];
    };
  };
  t.mock.method(globalThis, "fetch", async () => Response.json({ data: [] }));
  places.length = 0;
  known.years = [2001];
  await api.fixSongs([{ ...song, hasLyrics: true, year: null, path: "sibling.mp3" }]);
  assert.deepEqual(places.splice(0), [[null, 2001]]);
  assert.deepEqual(known.searched, []);
  known.albums = [{ browseId: "page", title: "Album", artists: ["Artist"] }];
  const bare = { ...song, hasLyrics: true, year: null, trackNumber: null };
  await api.fixSongs([{ ...bare, path: "numbered.mp3" }], "health");
  assert.deepEqual(places.splice(0), [[7, 2001]]);
  known.years = [];
  await api.fixSongs([{ ...bare, path: "searched.mp3" }], "health");
  assert.deepEqual(places.splice(0), [[7, 1999]]);
  assert.deepEqual(known.searched, ["Artist Album"], "an album's songs share one search");
  // An album without the song: it moves to its own release, unless its other songs may know better.
  known.songs = [
    {
      videoId: "v",
      title: "Song",
      artists: ["Artist"],
      album: "Album",
      albumId: "page",
      durationMs: 200000,
    },
  ];
  known.searched.length = 0;
  known.albums = [];
  const lost = { ...bare, trackNumber: 4, album: "Hits" };
  await api.fixSongs([{ ...lost, path: "alone.mp3" }], "health");
  assert.deepEqual(places.splice(0), [[7, 1999, "Album", "Artist"]]);
  assert.deepEqual(known.searched.splice(0), ["Artist Hits", "Song Artist"]);
  known.alone = false;
  await api.fixSongs([{ ...lost, path: "together.mp3" }], "health");
  await api.fixSongs([{ ...lost, path: "menu.mp3" }]);
  assert.deepEqual(places, []);
  known.alone = true;
  // On its own, Wave only fills: the song a Library Health run moved above stays on its album.
  const { fixSongAlone } = (await import(lookup)) as typeof import("./lyricsAndGenre.ts");
  const alone = (track: Parameters<typeof fixSongAlone>[0]) =>
    Effect.runPromise(
      fixSongAlone(track) as unknown as Parameters<typeof Effect.runPromise>[0],
    ) as Promise<import("./autoFixRun.ts").SongFix>;
  assert.equal((await alone({ ...lost, path: "stays.mp3" })).outcome.kind, "notFound");
  assert.deepEqual(places, []);
  known.songs = [];
  known.searched.length = 1;
  known.down = true;
  const other = { ...bare, album: "Other" };
  await api.fixSongs([{ ...other, path: "down.mp3" }], "health");
  await api.fixSongs([{ ...other, path: "rests.mp3" }], "health");
  assert.equal(known.searched.length, 2, "a failed search isn't asked for every song");
  assert.deepEqual(places, []);
  // LRCLIB says a song has no words: Library Health hears it, a plain Fix Songs doesn't.
  t.mock.method(globalThis, "fetch", async () =>
    Response.json([
      {
        trackName: "Song",
        artistName: "Artist",
        albumName: "Album",
        duration: 200,
        instrumental: true,
      },
    ]),
  );
  await api.fixSongs([{ ...song, path: "plain.mp3" }]);
  assert.deepEqual([...api.takeInstrumentals()], []);
  await api.fixSongs([{ ...song, path: "wordless.mp3" }], "health");
  assert.deepEqual([...api.takeInstrumentals()], ["wordless.mp3"]);
  assert.deepEqual([...api.takeInstrumentals()], []);
  // Each run keeps what it looked up, a plain one by its narrower search; a miss is kept too, and
  // a lookup no service answered isn't.
  const { kept, written } = (await import(boundary)) as unknown as {
    kept: [string, number, ...string[]][];
    written: { path: string; lyrics: unknown; genre: unknown; year: unknown; release: unknown }[];
  };
  const keptOf = (path: string) => kept.filter(([file]) => file === path);
  assert.deepEqual(keptOf("1.mp3"), [
    ["1.mp3", 1, "lyrics"],
    ["1.mp3", 1, "lyrics"],
  ]);
  assert.deepEqual(keptOf("2.mp3"), [["2.mp3", 0, "lyrics"]]);
  assert.deepEqual(keptOf("yt3.mp3"), [["yt3.mp3", 0, "place"]], "LRCLIB was down");
  assert.deepEqual(keptOf("7.mp3"), [], "no genre source answered");
  assert.deepEqual(keptOf("down.mp3"), [], "the album search failed");
  assert.deepEqual(keptOf("rests.mp3"), [], "the album search was resting");

  // On its own, Wave writes only what is empty and tells the file to keep its own.
  written.length = 0;
  t.mock.method(globalThis, "fetch", async () =>
    Response.json([
      {
        trackName: "Song",
        artistName: "Artist",
        albumName: "Album",
        duration: 200,
        plainLyrics: "Words",
      },
    ]),
  );
  const filled = await alone({ ...song, path: "alone-lyrics.mp3" });
  assert.equal(filled.outcome.kind, "updated");
  assert.deepEqual(filled.answered, ["lyrics"]);
  assert.deepEqual(
    written.map(({ path, genre, year, release }) => [path, genre, year, release]),
    [
      [
        "alone-lyrics.mp3",
        null,
        null,
        { coverUrl: null, album: null, albumArtist: null, replaceCover: false, keepOwn: true },
      ],
    ],
  );
  written.length = 0;
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 503 }));
  const down = await alone({ ...song, path: "alone-down.mp3" });
  assert.equal(down.outcome.kind, "failed");
  assert.deepEqual(down.answered, []);
  assert.deepEqual(written, []);

  // Too full to write safely: the outcome says so, and what was found counts as failed.
  const { WaveNative } = (await import(boundary)) as unknown as {
    WaveNative: { writeLyricsAndGenre: (...args: unknown[]) => Promise<unknown> };
  };
  const words = async () =>
    Response.json([
      {
        trackName: "Song",
        artistName: "Artist",
        albumName: "Album",
        duration: 200,
        plainLyrics: "Words",
      },
    ]);
  t.mock.method(globalThis, "fetch", words);
  const write = WaveNative.writeLyricsAndGenre;
  WaveNative.writeLyricsAndGenre = async () => ({
    failed: {
      step: "write",
      exception: "expo.modules.wavenative.tags.NoRoomToTagException",
      message: "full",
      fileExists: true,
      fileBytes: 1,
    },
  });
  const full = await alone({ ...song, path: "alone-full.mp3" });
  assert.deepEqual(full, {
    outcome: { kind: "failed", reason: "write", noRoom: true },
    answered: ["lyrics"],
  });

  // A run started by hand keeps it as a failure, as with any write that failed.
  const { failed } = (await import(boundary)) as unknown as { failed: [string, ...string[]][] };
  assert.deepEqual(failed, []);
  await api.fixSongs([{ ...song, path: "full.mp3" }], "health");
  WaveNative.writeLyricsAndGenre = async () => ({
    failed: {
      step: "write",
      exception: "java.io.IOException",
      message: "",
      fileExists: true,
      fileBytes: 1,
    },
  });
  await api.fixSongs([{ ...song, path: "unwritten.mp3" }]);
  assert.deepEqual(failed, [
    ["full.mp3", "lyrics"],
    ["unwritten.mp3", "lyrics"],
  ]);
  assert.deepEqual([...keptOf("full.mp3"), ...keptOf("unwritten.mp3")], []);

  // Given up while the file is written, a fix finishes the write and tells what it did.
  const giveUp = new AbortController();
  WaveNative.writeLyricsAndGenre = async (...args) => {
    giveUp.abort();
    return write(...args);
  };
  const told: string[] = [];
  await assert.rejects(
    Effect.runPromise(
      fixSongAlone({ ...song, path: "alone-stopped.mp3" }, ({ kind }) => told.push(kind)) as never,
      { signal: giveUp.signal },
    ),
  );
  assert.deepEqual(told, ["updated"]);
  WaveNative.writeLyricsAndGenre = write;

  // A run started by hand looks nothing up until Wave's own batch has ended.
  let letGo = () => {};
  api.endAutoFixWith(() => new Promise((resolve) => (letGo = resolve)));
  const asked = t.mock.method(globalThis, "fetch", words);
  const byHand = api.fixSongs([{ ...song, path: "by-hand.mp3" }]);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(asked.mock.callCount(), 0);
  assert.equal(api.fixSongsRun.get().status, "running", "it shows at once");
  letGo();
  await byHand;
  assert.ok(asked.mock.callCount() > 0);

  // A run started by hand carries a song's Leave as Is mark when it fills the track number.
  api.endAutoFixWith(async () => {});
  const { markState, healthRows } = (await import(boundary)) as unknown as {
    markState: { marks: ReadonlySet<string> };
    healthRows: Map<number, { recordingKey: string }>;
  };
  markState.marks = new Set(["lyrics\u001fold-key"]);
  healthRows.set(7, { recordingKey: "old-key" });
  const marked = {
    ...song,
    id: 7,
    path: "marked.mp3",
    videoId: "placed",
    hasLyrics: true,
    trackNumber: null,
  };
  await api.fixSongs([marked], "health");
  assert.equal(healthRows.get(7)?.recordingKey, "new-key");
  assert.ok(
    markState.marks.has("lyrics\u001fnew-key"),
    "the Leave as Is mark holds under the new recording key",
  );
});
