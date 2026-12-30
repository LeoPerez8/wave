import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { OpenedAlbum, OpenedArtist, OpenedSong } from "@wave/core";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// The long press of an opened result among the recent searches: which menu opens, for what.
const world = {
  calls: [] as unknown[][],
  /** What the song is now (`recentSongNow`), or a failed read. */
  song: null as unknown,
  /** The Library's copy of a streamed song. */
  copy: null as unknown,
  destination: undefined as unknown,
  libraryRead: true,
  ytMusic: true,
  work: Promise.resolve() as Promise<unknown>,
};
Object.assign(globalThis, { __recentMenu: world });
const W = "globalThis.__recentMenu";
const record = (...names: string[]) =>
  stubModule(
    names
      .map((n) => `export const ${n} = (...args) => void ${W}.calls.push(["${n}", ...args]);`)
      .join("\n"),
  );
const [{ openRecentMenu }] = await loadWithStubs<[typeof import("./recentMenu.ts")]>(
  [import.meta.resolve("./recentMenu.ts")],
  {
    "@/library/pageOpening": stubModule(
      `export const withPageDestination = async (tap, then) => then(${W}.destination, ${W}.libraryRead);`,
    ),
    "@/localisation/localisation": stubModule(
      `export const currentLocalisation = () => ({
         strings: { playbackText: { yTMusicIsOffSoOnlyYourLibraryPlays: "off" } },
       });`,
    ),
    "@/overlay/pressedMenu": stubModule(
      `export const openPressedMenu = (read) => { ${W}.work = read().then((open) => open?.()); };`,
    ),
    "@/overlay/toast": record("showToast"),
    "@/playback/ActionsMenu": record("openAlbumActions", "openArtistActions"),
    "@/settings/ytMusic": stubModule(`export const ytMusicEnabled = () => ${W}.ytMusic;`),
    "@/songs/mixedSongs": record("openMixedSongActions"),
    "@/ytmusic/libraryFinder": stubModule(
      `export const currentLibraryFinder = async () => () => ${W}.copy;`,
    ),
    "@/ytmusic/YtAlbumActions": record("openYtAlbumActions"),
    "@/ytmusic/YtArtistActions": record("openYtArtistActions"),
    "./openRecent": stubModule(
      `export const recentSongNow = async () => {
         if (${W}.song === "unread") throw new Error("no read");
         return ${W}.song;
       };`,
    ),
    "./recentSearches": record("removeRecentSearch"),
  },
);

beforeEach(() => {
  Object.assign(world, {
    song: null,
    copy: null,
    destination: undefined,
    libraryRead: true,
    ytMusic: true,
  });
});

const COVER = { thumbPath: null, artworkPath: null, imageUrl: "https://a/h.jpg" };
const artist: OpenedArtist = { kind: "artist", name: "Night Ferry", browseId: null, ...COVER };
const album: OpenedAlbum = {
  kind: "album",
  title: "Harbor",
  artist: "Night Ferry",
  artists: ["Night Ferry"],
  year: 2014,
  songCount: 10,
  libraryId: 7,
  browseId: "MPREb_h",
  ...COVER,
};
const stream = {
  videoId: "v1",
  title: "Low Lamp",
  artists: ["Night Ferry"],
  album: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
};
const song: OpenedSong = { kind: "song", source: "stream", song: stream };

const entryOf = (result: OpenedArtist | OpenedAlbum | OpenedSong) =>
  ({ kind: "opened", id: 1, at: 1, result }) as const;
const hold = async (result: Parameters<typeof entryOf>[0]): Promise<unknown[][]> => {
  world.calls = [];
  openRecentMenu(entryOf(result));
  await world.work;
  return world.calls;
};

test("a song opens the Library's menu while the Library has it, else its stream's", async () => {
  const track = { id: 5 };
  world.song = { source: "library", track };
  assert.deepEqual(await hold(song), [["openMixedSongActions", { source: "library", track }]]);
  world.song = { source: "stream", song: stream };
  assert.deepEqual(await hold(song), [["openMixedSongActions", world.song]]);
  world.copy = track;
  assert.deepEqual(await hold(song), [["openMixedSongActions", { source: "library", track }]]);
});

test("an album or artist opens the menu of the page its tap opens", async () => {
  world.destination = { kind: "album", album: { id: 7 }, integrated: true };
  assert.deepEqual(await hold(album), [["openAlbumActions", { id: 7 }]]);
  world.destination = { kind: "artist", artist: { id: 4 }, integrated: true };
  assert.deepEqual(await hold(artist), [["openArtistActions", { id: 4 }]]);
  world.destination = { kind: "yt-album", browseId: "MPREb_h" };
  assert.deepEqual(await hold(album), [
    [
      "openYtAlbumActions",
      {
        browseId: "MPREb_h",
        title: "Harbor",
        line: "Night Ferry",
        artworkUrl: "https://a/h.jpg",
      },
    ],
  ]);
  world.destination = { kind: "yt-artist", name: "Night Ferry", browseId: null };
  assert.deepEqual(await hold(artist), [
    ["openYtArtistActions", { name: "Night Ferry", browseId: null, artworkUrl: "https://a/h.jpg" }],
  ]);
});

test("with YT Music off, what only it has says so", async () => {
  world.ytMusic = false;
  world.song = "off";
  world.destination = { kind: "yt-album", browseId: "MPREb_h" };
  assert.deepEqual(await hold(song), [["showToast", "off"]]);
  assert.deepEqual(await hold(album), [["showToast", "off"]]);
});

test("what is gone leaves the list; a Library that can't be read takes nothing off", async () => {
  assert.deepEqual(await hold(song), [["removeRecentSearch", entryOf(song)]]);
  assert.deepEqual(await hold(album), [["removeRecentSearch", entryOf(album)]]);
  world.song = "unread";
  world.libraryRead = false;
  assert.deepEqual(await hold(song), []);
  assert.deepEqual(await hold(album), []);
});
