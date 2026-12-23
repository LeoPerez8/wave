import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { libraryFinder, type OpenedAlbum, type OpenedLibrarySong } from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A tap on an opened result among the recent searches. What it starts is stubbed and recorded;
// where a page leads and which song is the one kept are the real decisions.
const world = {
  calls: [] as unknown[][],
  /** The Library's lists in memory, or null before they are read. */
  rows: null as null | { songs: object[]; albums: object[]; artists: object[]; genres: object[] },
  /** What a read under the tap's names gives; null when it fails. */
  named: null as null | { albums: object[]; artists: object[] },
  songs: [] as Song[],
  broken: false,
  ytMusic: true,
};
interface Song {
  id: number;
  title: string;
  artist: string;
  durationMs: number;
}
Object.assign(globalThis, {
  __openRecent: world,
  __openRecentFinder: () => libraryFinder(world.songs),
});
const W = "globalThis.__openRecent";
const record = (...names: string[]) =>
  names
    .map(
      (name) =>
        `export const ${name} = (...args) => void ${W}.calls.push([${JSON.stringify(name)}, ...args]);`,
    )
    .join("\n");
const text = { yTMusicIsOffSoOnlyYourLibraryPlays: "off" };
const [{ openRecentResult }] = await loadWithStubs<[typeof import("./openRecent.ts")]>(
  [import.meta.resolve("./openRecent.ts")],
  {
    "@/library/routes": stubModule(
      `${record("openAlbum", "openArtist")} export const currentPath = () => "/search";`,
    ),
    "@/ytmusic/routes": stubModule(record("openYtAlbum", "openYtArtist", "openYtArtistNamed")),
    "@/library/pageOpening": import.meta.resolve("../library/pageOpening.ts"),
    "@/library/libraryRows": stubModule(`export const libraryRows = () => ${W}.rows;`),
    "@/library/readNamedRows": stubModule(
      `export const readNamedRows = async () => {
         if (${W}.named === null) throw new Error("no read");
         return ${W}.named;
       };`,
    ),
    "@/library/LibraryStore": stubModule(
      `export const LibraryStore = { use: (f) => f({
         songsWithIds: (ids) => ${W}.songs.filter((song) => ids.includes(song.id)),
       }) };`,
    ),
    "@/library/runtime": stubModule(
      `export const appRuntime = { runPromise: async (value) => {
         if (${W}.broken) throw new Error("no read");
         return value;
       } };`,
    ),
    "@/ytmusic/libraryFinder": stubModule(
      `export const currentLibraryFinder = async () => globalThis.__openRecentFinder();`,
    ),
    "@/localisation/localisation": stubModule(
      `export const currentLocalisation = () => ({ strings: { playbackText: ${JSON.stringify(text)} } });`,
    ),
    "@/overlay/toast": stubModule(record("showToast")),
    "@/settings/ytMusic": stubModule(`export const ytMusicEnabled = () => ${W}.ytMusic;`),
    "./playSearchSong": stubModule(record("playSearchSong")),
    "./recentSearches": stubModule(record("rememberOpened", "removeRecentSearch")),
    "./resultTap": stubModule(`export const openedSong = (song) => ({ now: song.track.id });`),
  },
);

beforeEach(() => {
  Object.assign(world, {
    calls: [],
    rows: null,
    named: { albums: [], artists: [] },
    songs: [],
    broken: false,
    ytMusic: true,
  });
});

type Entry = Parameters<typeof openRecentResult>[0];
const entryOf = (result: Entry["result"]): Entry => ({ kind: "opened", id: 1, at: 1, result });
const tap = async (result: Entry["result"]): Promise<unknown[][]> => {
  world.calls = [];
  await openRecentResult(entryOf(result));
  return world.calls;
};

const NO_COVER = { thumbPath: null, artworkPath: null, imageUrl: null };
const FERRY = { id: 4, name: "Night Ferry" };
const harbor = (id: number, title = "Harbor") => ({ id, title, albumArtistIds: [4], year: 2014 });
const album: OpenedAlbum = {
  kind: "album",
  title: "Harbor",
  artist: "Night Ferry",
  artists: ["Night Ferry"],
  year: 2014,
  songCount: 10,
  libraryId: 7,
  browseId: null,
  ...NO_COVER,
};
const song: OpenedLibrarySong = {
  kind: "song",
  source: "library",
  libraryId: 5,
  title: "Low Lamp",
  artist: "Night Ferry",
  artists: ["Night Ferry"],
  album: "Harbor",
  durationMs: 200_000,
  explicit: false,
  videoId: null,
  ...NO_COVER,
};
const lowLamp = (id: number): Song => ({
  id,
  title: "Low Lamp",
  artist: "Night Ferry",
  durationMs: 200_000,
});
const glassTide = (id: number): Song => ({ ...lowLamp(id), title: "Glass Tide" });

test("an album in the Library opens its page and moves up, before the tap returns", () => {
  const row = harbor(7);
  world.rows = { songs: [], genres: [], artists: [FERRY], albums: [harbor(6, "Lamps"), row] };
  void openRecentResult(entryOf(album));
  assert.deepEqual(world.calls, [["openAlbum", 7, row, { integrated: true }]]);
});

test("an album whose id a scan gave to another opens by its names", async () => {
  const row = harbor(9);
  world.named = { artists: [FERRY], albums: [harbor(7, "Glass Tide"), row] };
  assert.deepEqual(await tap(album), [
    ["openAlbum", 9, row, { integrated: true }],
    ["rememberOpened", album],
  ]);
});

test("an album gone from the Library opens on YouTube Music when known, else its row leaves", async () => {
  const online = { ...album, browseId: "MPREb_h", imageUrl: "https://a/h.jpg" };
  const head = { title: "Harbor", line: "Night Ferry", artworkUrl: "https://a/h.jpg" };
  assert.deepEqual(await tap(online), [
    ["openYtAlbum", "MPREb_h", head],
    ["rememberOpened", online],
  ]);
  // With YouTube Music off too: its page says so itself.
  world.ytMusic = false;
  assert.deepEqual((await tap(online))[0], ["openYtAlbum", "MPREb_h", head]);
  assert.deepEqual(await tap(album), [["removeRecentSearch", entryOf(album)]]);
});

test("a Library that can't be read takes no row off the list", async () => {
  world.named = null;
  assert.deepEqual(await tap(album), []);
  world.broken = true;
  assert.deepEqual(await tap(song), []);
});

test("an artist opens in the Library, or on YouTube Music once they left it", async () => {
  const artist = { kind: "artist", name: "Night Ferry", browseId: null, ...NO_COVER } as const;
  world.named = { artists: [FERRY], albums: [] };
  assert.deepEqual((await tap(artist))[0], ["openArtist", 4, FERRY, { integrated: true }]);
  world.named = { artists: [], albums: [] };
  assert.deepEqual((await tap(artist))[0], ["openYtArtistNamed", "Night Ferry", false]);
  assert.deepEqual((await tap({ ...artist, browseId: "UC-nf" }))[0], [
    "openYtArtist",
    "UC-nf",
    "Night Ferry",
    null,
  ]);
});

test("a song plays as its search result does; one whose id is another's now is found by name", async () => {
  world.songs = [lowLamp(5)];
  assert.deepEqual(await tap(song), [
    ["rememberOpened", { now: 5 }],
    ["playSearchSong", { source: "library", track: lowLamp(5) }],
  ]);
  world.songs = [glassTide(5), lowLamp(8)];
  assert.deepEqual((await tap(song))[1], [
    "playSearchSong",
    { source: "library", track: lowLamp(8) },
  ]);
});

test("a song gone from the Library streams when its video is known, else its row leaves", async () => {
  world.songs = [glassTide(5)];
  assert.deepEqual(await tap(song), [["removeRecentSearch", entryOf(song)]]);
  const downloaded = { ...song, videoId: "v1" };
  const [kept, played] = await tap(downloaded);
  assert.deepEqual(kept, ["rememberOpened", downloaded]);
  assert.equal((played as [string, { song: { videoId: string } }])[1].song.videoId, "v1");
  world.ytMusic = false;
  assert.deepEqual(await tap(downloaded), [["showToast", "off"]]);
});

test("a song still being looked for gives way to the next tap", async () => {
  world.songs = [lowLamp(5), { ...glassTide(6) }];
  world.calls = [];
  await Promise.all([
    openRecentResult(entryOf(song)),
    openRecentResult(entryOf({ ...song, title: "Glass Tide", libraryId: 6 })),
  ]);
  assert.deepEqual(world.calls, [
    ["rememberOpened", { now: 6 }],
    ["playSearchSong", { source: "library", track: glassTide(6) }],
  ]);
});
