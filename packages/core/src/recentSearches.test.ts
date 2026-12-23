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
      [album(), album({ title: "Harbor (Deluxe)" })],
      [album(), album({ artists: ["Glass Tide"] })],
      [album(), album({ year: 2020 })],
      [song(), song({ durationMs: 320_000 })],
      [song(), song({ artist: "Glass Tide" })],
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

test("a row under the song's old id is that song only when title, artist and length agree", () => {
  const row = { title: "Low Lamp", artist: "Night Ferry", durationMs: 200_400 };
  assert.equal(isOpenedSong(song(), row), true);
  assert.equal(isOpenedSong(song(), { ...row, title: "Glass Tide" }), false);
  assert.equal(isOpenedSong(song(), { ...row, artist: "Glass Tide" }), false);
  assert.equal(isOpenedSong(song(), { ...row, durationMs: 320_000 }), false);
  assert.equal(isOpenedSong(song({ title: "???" }), { ...row, title: "???" }), true);
});

test("an opened album goes by its names; the id it had only picks among them", () => {
  const artists = [{ id: 1, name: "Night Ferry" }];
  const shelf = (id: number, title: string) => ({
    id,
    title,
    albumArtistIds: [1],
    year: 2014,
    trackCount: 10,
  });
  const opens = (result: OpenedAlbum, albums: readonly ReturnType<typeof shelf>[]) => {
    const page = pageDestination(openedPageTap(result), {
      library: pageLibrary(artists, albums),
      enabled: true,
    });
    return page?.kind === "album" ? page.album.id : page?.kind;
  };
  assert.equal(opens(album(), [shelf(3, "Harbor (Deluxe)"), shelf(7, "Harbor")]), 7);
  // A scan gave its id to another album, and the album another id.
  assert.equal(opens(album(), [shelf(7, "Glass Tide"), shelf(9, "Harbor")]), 9);
  assert.equal(opens(album(), [shelf(7, "Glass Tide")]), undefined);
  assert.equal(opens(album({ browseId: "MPREb_h" }), []), "yt-album");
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
