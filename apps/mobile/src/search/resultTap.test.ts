import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

import { stubModule } from "../perf/reactCompilerBuilds.ts";

// A result row's tap, which both the row and Search's search key run (#1953). What a tap
// starts (a route, a song playing) is stubbed and recorded.
const calls = stubModule("export const calls = [];");
const record = (...names: string[]) =>
  `import { calls } from ${JSON.stringify(calls)};
   ${names
     .map(
       (name) =>
         `export const ${name} = (...args) => void calls.push([${JSON.stringify(name)}, ...args]);`,
     )
     .join("\n")}`;
const stubs: Record<string, string> = {
  "@/library/routes": stubModule(
    `${record("openAlbum", "openArtist", "openGenre", "openPlaylist")}
     export const currentPath = () => "/search";`,
  ),
  "@/ytmusic/routes": stubModule(
    record("openYtAlbum", "openYtArtist", "openYtArtistNamed", "openYtPlaylist"),
  ),
  "./playSearchSong": stubModule(record("playSearchSong")),
  // The real decision, over a stubbed Library and stubbed routes.
  "@/library/pageOpening": import.meta.resolve("../library/pageOpening.ts"),
  "@/settings/ytMusic": stubModule("export const ytMusicEnabled = () => true;"),
  "@/nowPlaying/sheet": stubModule("export const isNowPlayingShown = () => false;"),
  "@/library/libraryRows": stubModule(
    `const none = { songs: [], genres: [], artists: [], albums: [] };
     export const libraryRows = () => globalThis.__resultTapLibrary ?? none;`,
  ),
  "@/library/readNamedRows": stubModule("export const readNamedRows = async () => null;"),
};
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const stub = stubs[specifier];
    return stub === undefined ? nextResolve(specifier, context) : { url: stub, shortCircuit: true };
  },
});
let tap: typeof import("./resultTap.ts");
let started: unknown[][];
try {
  tap = await import("./resultTap.ts");
  ({ calls: started } = (await import(calls)) as { calls: unknown[][] });
} finally {
  hooks.deregister();
}

type Row = Parameters<typeof tap.tapResultRow>[0];

/** What the last tap gave to keep among the recent searches; null for the text typed. */
let kept: unknown;

/** Taps [row] and returns what it started, "open" for the search being remembered. */
const tapped = (row: Row, integrated = false): unknown[][] => {
  started.length = 0;
  tap.tapResultRow(row, {
    integrated,
    onOpen: (opened) => {
      kept = opened;
      started.push(["open"]);
    },
    onGeniusHit: (hit) => void started.push(["geniusHit", hit]),
  });
  return [...started];
};

const song = { id: 5, title: "Teardrop", artist: "Massive Attack", album: "Mezzanine" };
const album = { id: 7, title: "Mezzanine", albumArtist: "Massive Attack" };

test("a Library song plays as a tap in Search plays it", () => {
  const row = {
    type: "hit",
    key: "song:5",
    hit: { kind: "song", name: song.title, also: [], song },
    top: true,
    artistSongs: null,
  } as unknown as Row;
  assert.deepEqual(tapped(row), [["open"], ["playSearchSong", { source: "library", track: song }]]);
});

test("a Library album opens, integrated while Search shows YouTube Music", () => {
  const row = {
    type: "hit",
    key: "album:7",
    hit: { kind: "album", name: album.title, also: [], album },
    top: true,
    artistSongs: null,
  } as unknown as Row;
  assert.deepEqual(tapped(row, true), [["open"], ["openAlbum", 7, album, { integrated: true }]]);
});

// Search's streamed songs aren't gated rows (SearchResultsList's entries), so the row's tap and
// the search key both reach this: the stream plays as Core's `searchSongTap` decides.
test("a YT Music song plays its stream", () => {
  const ytSong = { videoId: "u7K72X4eo_s", title: "Teardrop", artists: [] };
  const row = { type: "ytSong", key: "yt-song:u7K72X4eo_s", song: ytSong, top: true };
  assert.deepEqual(tapped(row as unknown as Row), [
    ["open"],
    ["playSearchSong", { source: "stream", song: ytSong }],
  ]);
});

test("a YT Music artist opens its YouTube Music page", () => {
  const artist = { name: "Massive Attack", browseId: "UC-ma", artworkUrl: "https://a/ma.jpg" };
  const row = { type: "ytArtist", key: "yt-artist:UC-ma", artist, top: true } as unknown as Row;
  assert.deepEqual(tapped(row), [
    ["open"],
    ["openYtArtist", "UC-ma", "Massive Attack", "https://a/ma.jpg"],
  ]);
});

test("a YT Music album the Library has opens the Library album, integrated", () => {
  const owned = { id: 7, title: "Mezzanine", albumArtistIds: [4] };
  Object.assign(globalThis, {
    __resultTapLibrary: {
      songs: [],
      genres: [],
      artists: [{ id: 4, name: "Massive Attack" }],
      albums: [owned],
    },
  });
  try {
    const ytAlbum = {
      kind: "album",
      browseId: "MPREb_mezz",
      title: "Mezzanine (Deluxe)",
      artists: ["Massive Attack"],
      artworkUrl: null,
    };
    const row = { type: "ytAlbum", key: "yt-album:MPREb_mezz", album: ytAlbum, top: true };
    assert.deepEqual(tapped(row as unknown as Row), [
      ["open"],
      ["openAlbum", 7, owned, { integrated: true }],
    ]);
  } finally {
    Object.assign(globalThis, { __resultTapLibrary: null });
  }
});

test("a YT Music album the Library lacks opens its YouTube Music page", () => {
  const ytAlbum = {
    kind: "album",
    browseId: "MPREb_heli",
    title: "Heligoland",
    artists: ["Massive Attack"],
    artworkUrl: null,
  };
  const row = { type: "ytAlbum", key: "yt-album:MPREb_heli", album: ytAlbum, top: true };
  assert.deepEqual(tapped(row as unknown as Row), [
    ["open"],
    [
      "openYtAlbum",
      "MPREb_heli",
      { browseId: "MPREb_heli", title: "Heligoland", line: "Massive Attack", artworkUrl: null },
    ],
  ]);
});

test("a lyric plays its song; a Genius lyric goes to the Genius lookup", () => {
  const lyric = { type: "lyric", key: "lyrics:5", hit: { source: "library", song } };
  assert.deepEqual(tapped(lyric as unknown as Row), [
    ["open"],
    ["playSearchSong", { source: "library", track: song }],
  ]);
  const hit = { id: 8, title: "Teardrop" };
  const genius = { type: "geniusLyric", key: "genius-lyrics:8", hit };
  // The search is kept once the lookup says what the hit is.
  assert.deepEqual(tapped(genius as unknown as Row), [["geniusHit", hit]]);
});

test("a section head or a quiet line does nothing", () => {
  assert.deepEqual(tapped({ type: "heading", key: "heading:top", label: "Top" }), []);
  assert.deepEqual(tapped({ type: "note", key: "note", text: "Offline" }), []);
});

test("an artist, album or song opened is kept with its cover; a playlist or genre keeps the text", () => {
  const local = { thumbPath: "/art/a_thumb.jpg", artworkPath: "/art/a.jpg" };
  const hit = (value: object) => ({ type: "hit", key: "hit", hit: value }) as unknown as Row;
  const keptOf = (row: Row) => {
    tapped(row);
    return kept;
  };
  assert.deepEqual(
    keptOf(hit({ kind: "artist", artist: { id: 4, name: "Massive Attack", ...local } })),
    { kind: "artist", name: "Massive Attack", browseId: null, ...local, imageUrl: null },
  );
  assert.deepEqual(
    keptOf(hit({ kind: "album", album: { ...album, year: 1998, trackCount: 11, ...local } })),
    {
      kind: "album",
      title: "Mezzanine",
      artist: "Massive Attack",
      artists: ["Massive Attack"],
      year: 1998,
      songCount: 11,
      libraryId: 7,
      browseId: null,
      ...local,
      imageUrl: null,
    },
  );
  const track = { ...song, durationMs: 330_000, explicit: "clean", ...local };
  const librarySong = {
    kind: "song",
    source: "library",
    libraryId: 5,
    title: "Teardrop",
    artist: "Massive Attack",
    artists: ["Massive Attack"],
    album: "Mezzanine",
    durationMs: 330_000,
    explicit: false,
    videoId: null,
    ...local,
    imageUrl: null,
  };
  assert.deepEqual(keptOf(hit({ kind: "song", song: track })), librarySong);
  const lyric = { type: "lyric", key: "lyrics:5", hit: { source: "library", song: track } };
  assert.deepEqual(keptOf(lyric as unknown as Row), librarySong);
  const ytArtist = { name: "Massive Attack", browseId: "UC-ma", artworkUrl: "https://a/ma.jpg" };
  assert.deepEqual(keptOf({ type: "ytArtist", artist: ytArtist } as unknown as Row), {
    kind: "artist",
    name: "Massive Attack",
    browseId: "UC-ma",
    thumbPath: null,
    artworkPath: null,
    imageUrl: "https://a/ma.jpg",
  });
  assert.equal(keptOf(hit({ kind: "playlist", playlist: { id: 1, name: "Drive" } })), null);
  assert.equal(keptOf(hit({ kind: "genre", genre: { id: 1, name: "Trip hop" } })), null);
});
