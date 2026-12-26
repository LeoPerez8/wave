import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  isOpenedSong,
  openedPageTap,
  openedStream,
  pageDestination,
  pageLibrary,
  readOpenedResult,
  RECENT_SEARCHES,
  rememberRecent,
  restoreRecent,
  type OpenedAlbum,
  type OpenedArtist,
  type OpenedLibrarySong,
  type OpenedResult,
  type RecentEntry,
} from "./index.ts";

const NO_COVER = { thumbPath: null, artworkPath: null, imageUrl: null };
const artist = (name: string, browseId: string | null = null): OpenedArtist => ({
  kind: "artist",
  name,
  browseId,
  ...NO_COVER,
});
const album = (facts: Partial<OpenedAlbum> = {}): OpenedAlbum => ({
  kind: "album",
  title: "Harbor",
  artist: "Night Ferry",
  artists: ["Night Ferry"],
  year: 2014,
  songCount: 10,
  libraryId: 7,
  browseId: null,
  ...NO_COVER,
  ...facts,
});
const song = (facts: Partial<OpenedLibrarySong> = {}): OpenedLibrarySong => ({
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
  ...facts,
});
const stream = (videoId: string, title = "Low Lamp", durationMs = 200_000): OpenedResult => ({
  kind: "song",
  source: "stream",
  song: {
    videoId,
    title,
    artists: ["Night Ferry"],
    album: null,
    durationMs,
    artworkUrl: null,
    explicit: false,
  },
});

const text = (query: string, at = 1): RecentEntry => ({ kind: "text", query, at });
const opened = (result: OpenedResult, at = 1): RecentEntry => ({ kind: "opened", result, at });
/** [entries] put in one after another, the last of them the newest. */
const listOf = (...entries: RecentEntry[]): readonly RecentEntry[] =>
  entries.reduce<readonly RecentEntry[]>(
    (list, entry, index) => rememberRecent(list, { ...entry, at: index + 1 }),
    [],
  );
const names = (list: readonly RecentEntry[]): string[] =>
  list.map((entry) => {
    if (entry.kind === "text") return entry.query;
    const { result } = entry;
    if (result.kind === "artist") return `artist ${result.name}`;
    if (result.kind === "album") return `album ${result.title}`;
    return `song ${result.source === "library" ? result.title : result.song.title}`;
  });

describe("rememberRecent: texts", () => {
  test("puts the newest first", () => {
    assert.deepEqual(names(listOf(text("radiohead"), text("bjork"), text("beyonce"))), [
      "beyonce",
      "bjork",
      "radiohead",
    ]);
  });

  test("searching again moves it up, ignoring case, accents and punctuation, newest spelling", () => {
    const list = listOf(text("AC/DC"), text("bjork"), text("radiohead"), text("Björk"));
    assert.deepEqual(names(list), ["Björk", "radiohead", "AC/DC"]);
    assert.deepEqual(names(rememberRecent(list, text("ac dc"))), ["ac dc", "Björk", "radiohead"]);
  });

  test("keeps the text as typed, without surrounding or repeated spaces", () => {
    assert.deepEqual(names(listOf(text("  massive   attack "))), ["massive attack"]);
  });

  test("a text with no letters or digits leaves the list as it was", () => {
    const list = listOf(text("bjork"));
    assert.equal(rememberRecent(list, text("   ")), list);
    assert.equal(rememberRecent(list, text("?!")), list);
  });

  test("keeps the newest 10, texts and opened results together", () => {
    const list = listOf(
      ...Array.from({ length: 6 }, (_, at) => text(`search ${at}`)),
      ...Array.from({ length: 6 }, (_, at) => opened(artist(`Artist ${at}`))),
    );
    assert.equal(list.length, RECENT_SEARCHES);
    assert.deepEqual([names(list)[0], names(list).at(-1)], ["artist Artist 5", "search 2"]);
  });

  test("the newest row has the latest time, though the clock went back", () => {
    const list = rememberRecent([text("bjork", 5_000)], text("radiohead", 100));
    assert.deepEqual(
      list.map(({ at }) => at),
      [5_001, 5_000],
    );
  });
});

describe("rememberRecent: opened results", () => {
  test("a submitted text stays, though it names what was opened", () => {
    assert.deepEqual(names(listOf(text("Night Ferry"), opened(artist("Night Ferry")))), [
      "artist Night Ferry",
      "Night Ferry",
    ]);
  });

  test("an artist, album or song opened again moves up instead of repeating", () => {
    for (const [first, again] of [
      [artist("Night Ferry"), artist("night ferry", "UC-nf")],
      [album(), album({ libraryId: 99 })],
      [album(), album({ libraryId: null, year: null, browseId: "MPREb_h" })],
      [song(), song({ libraryId: 99, durationMs: 201_000 })],
      [song(), stream("v1")],
      [stream("v1"), song()],
      [song({ videoId: "v1" }), stream("v1", "Low Lamp (Official Audio)")],
    ] as const) {
      const list = listOf(opened(first), text("other"), opened(again));
      assert.equal(list.length, 2, JSON.stringify(again));
      assert.deepEqual(list[0], { kind: "opened", result: again, at: 3 });
    }
  });

  test("namesakes are kept apart", () => {
    for (const [first, second] of [
      [artist("Night Ferry", "UC-one"), artist("Night Ferry", "UC-two")],
      [artist("Harbor"), album({ artists: ["Harbor"] })],
      [album(), album({ libraryId: 8, title: "Harbor (Deluxe)" })],
      [album(), album({ libraryId: 8, artists: ["Glass Tide"] })],
      [album(), album({ libraryId: 8, year: 2020 })],
      [song(), song({ durationMs: 320_000 })],
      [song(), song({ libraryId: 6, artist: "Glass Tide" })],
    ] as const)
      assert.equal(listOf(opened(first), opened(second)).length, 2, JSON.stringify(second));
  });
});

test("Undo puts what was cleared after what was made since, each once, no more than are kept", () => {
  const cleared = listOf(text("bjork"), opened(artist("Night Ferry")), opened(song()));
  assert.deepEqual(restoreRecent([], cleared), cleared);
  const since = listOf(opened(artist("night ferry")), text("Björk"));
  assert.deepEqual(names(restoreRecent(since, cleared)), [
    "Björk",
    "artist night ferry",
    "song Low Lamp",
  ]);
  const full = listOf(...Array.from({ length: RECENT_SEARCHES }, (_, at) => text(`q${at}`)));
  const back = names(restoreRecent([text("new")], full));
  assert.deepEqual([back.length, back[0], back.at(-1)], [RECENT_SEARCHES, "new", "q1"]);
});

const at = (id: number, facts: object = {}) => ({
  id,
  title: "Low Lamp",
  artist: "Night Ferry",
  durationMs: 200_000,
  ...facts,
});

test("the row under the song's id is that song: under its names, or edited with its length kept", () => {
  assert.equal(isOpenedSong(song(), at(5, { durationMs: 200_400 })), true);
  // Song Details and Fix Song change the tags, never the audio.
  assert.equal(isOpenedSong(song(), at(5, { title: "Glass Tide" })), true);
  assert.equal(isOpenedSong(song(), at(5, { title: "Glass Tide", artist: "Harbor" })), true);
  for (const [title, artist] of [
    ["Track 01", "Unknown Artist"],
    ["÷", "Ed Sheeran"],
    ["Heart", "!!!"],
    ["( )", "Unknown Artist"],
  ] as const)
    assert.equal(
      isOpenedSong(song({ title, artist }), at(5, { title, artist, durationMs: 200_400 })),
      true,
      title,
    );
});

test("a file another song's took the place of keeps the id, and is another song", () => {
  assert.equal(isOpenedSong(song(), at(5, { title: "Glass Tide", durationMs: 200_001 })), false);
  assert.equal(isOpenedSong(song(), at(5, { durationMs: 320_000 })), false);
  const untagged = { title: "Track 01", artist: "Unknown Artist" };
  assert.equal(isOpenedSong(song(untagged), at(5, { ...untagged, durationMs: 320_000 })), false);
  // No length to go by: its names have to agree.
  const unread = song({ durationMs: 0 });
  assert.equal(isOpenedSong(unread, at(5, { title: "Glass Tide", durationMs: 0 })), false);
  assert.equal(isOpenedSong(unread, at(5, { durationMs: 0 })), true);
});

test("under another id only its names find it; an untagged one needs its exact length", () => {
  assert.equal(isOpenedSong(song(), at(8)), true);
  assert.equal(isOpenedSong(song(), at(8, { title: "Glass Tide" })), false);
  const untagged = { title: "Track 01", artist: "Unknown Artist" };
  assert.equal(isOpenedSong(song(untagged), at(8, untagged)), true);
  assert.equal(isOpenedSong(song(untagged), at(8, { ...untagged, durationMs: 200_400 })), false);
  assert.equal(isOpenedSong(song({ title: "÷" }), at(8, { title: "÷" })), true);
  assert.equal(isOpenedSong(song({ title: "÷" }), at(8, { title: "×" })), false);
});

test("a song opened again after its tags changed, or with none, takes one row", () => {
  for (const [first, again] of [
    [song(), song({ title: "Low Lamp (Live)" })],
    [
      song({ title: "Track 01", artist: "Unknown Artist" }),
      song({ title: "Track 01", artist: "Unknown Artist" }),
    ],
    [song({ artist: "!!!" }), song({ artist: "!!!" })],
    [album(), album({ title: "HARBOR", artists: ["Someone"] })],
  ] as const)
    assert.equal(listOf(opened(first), opened(again)).length, 1, JSON.stringify(again));
  const other = song({ title: "Glass Tide", durationMs: 90_000 });
  assert.equal(listOf(opened(song()), opened(other)).length, 2, "another song in its file's place");
});

describe("an opened album or artist finds its page", () => {
  const artists = [
    { id: 1, name: "Night Ferry" },
    { id: 2, name: "!!!" },
    { id: 3, name: "???" },
    { id: 4, name: "Unknown Artist" },
    { id: 5, name: "Beyonce" },
    { id: 6, name: "Beyoncé" },
  ];
  const shelf = (id: number, title: string, artistId = 1) => ({
    id,
    title,
    albumArtistIds: [artistId],
    year: 2014,
    trackCount: 10,
  });
  const opens = (
    result: OpenedAlbum | OpenedArtist,
    albums: readonly ReturnType<typeof shelf>[] = [],
  ) => {
    const page = pageDestination(openedPageTap(result), {
      library: pageLibrary(artists, albums),
      enabled: true,
    });
    return page?.kind === "album"
      ? page.album.id
      : page?.kind === "artist"
        ? page.artist.id
        : page?.kind;
  };

  test("an album by its id, whatever its names say to matching", () => {
    assert.equal(opens(album(), [shelf(3, "Harbor (Deluxe)"), shelf(7, "Harbor")]), 7);
    for (const [title, artist, artistId] of [
      ["÷", "Night Ferry", 1],
      ["( )", "Unknown Artist", 4],
      ["Myth Takes", "!!!", 2],
    ] as const)
      assert.equal(
        opens(album({ title, artist, artists: [artist] }), [shelf(7, title, artistId)]),
        7,
        title,
      );
  });

  test("an album that left and came back under another id by its names, as written if need be", () => {
    assert.equal(opens(album(), [shelf(9, "Harbor")]), 9);
    assert.equal(opens(album({ title: "÷" }), [shelf(8, "×"), shelf(9, "÷")]), 9);
    assert.equal(opens(album({ title: "÷" }), [shelf(8, "×")]), undefined);
    assert.equal(opens(album({ artists: ["!!!"] }), [shelf(8, "Harbor", 3)]), undefined);
    assert.equal(opens(album({ artists: ["!!!"] }), [shelf(9, "Harbor", 2)]), 9);
    // Nobody's name tells no namesakes apart: the year has to agree too.
    const untagged = album({ artists: ["Unknown Artist"] });
    assert.equal(opens(untagged, [shelf(9, "Harbor", 4)]), 9);
    assert.equal(opens({ ...untagged, year: 1999 }, [shelf(9, "Harbor", 4)]), undefined);
  });

  test("one that left opens on YouTube Music when known", () => {
    assert.equal(opens(album(), [shelf(9, "Glass Tide")]), undefined);
    assert.equal(opens(album({ browseId: "MPREb_h" })), "yt-album");
  });

  test("an artist by the name as written, then as matching reads it", () => {
    assert.equal(opens(artist("!!!")), 2);
    assert.equal(opens(artist("???")), 3);
    assert.equal(opens(artist("$$$")), "yt-artist");
    assert.equal(opens(artist("Unknown Artist")), 4);
    assert.equal(opens(artist("Beyoncé")), 6);
    assert.equal(opens(artist("Beyonce")), 5);
    assert.equal(opens(artist("night ferry")), 1);
    // YouTube Music's stand-in is not the Library's.
    assert.equal(opens(artist("Unknown Artist", "UC_u")), "yt-artist");
  });
});

test("a song that left streams from the video it was downloaded from, when known", () => {
  assert.equal(openedStream(song()), null);
  assert.deepEqual(openedStream(song({ videoId: "v1", durationMs: 0 })), {
    videoId: "v1",
    title: "Low Lamp",
    artists: ["Night Ferry"],
    album: "Harbor",
    durationMs: null,
    artworkUrl: null,
    explicit: false,
  });
});

test("an opened result reads back as it was stored; other text reads as none", () => {
  for (const result of [artist("Night Ferry"), album(), song(), stream("v1")])
    assert.deepEqual(readOpenedResult(JSON.stringify(result)), result);
  for (const other of [
    "",
    "{",
    "null",
    "[]",
    '"night ferry"',
    '{"kind":"playlist","name":"Drive"}',
    JSON.stringify({ ...artist("Night Ferry"), name: 1 }),
    JSON.stringify({ ...album(), artists: "Night Ferry" }),
    JSON.stringify({ ...song(), libraryId: null }),
    JSON.stringify({ kind: "song", source: "stream", song: null }),
  ])
    assert.equal(readOpenedResult(other), null, other);
});
