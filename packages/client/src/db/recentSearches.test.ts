import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { RECENT_SEARCHES, type OpenedAlbum, type OpenedLibrarySong } from "@wave/core";
import { eq, sql } from "drizzle-orm";

import { backfillRecordingTitles, selectSongsWritten } from "./matchingSong.ts";
import {
  clearRecentSearches,
  listRecentSearches,
  recentTexts,
  rememberOpened,
  rememberSearch,
  removeRecentSearch,
  restoreRecentSearches,
  type RecentSearch,
} from "./recentSearches.ts";
import * as schema from "./schema.ts";
import {
  addTrack,
  closeTestDatabase,
  openTestDatabase,
  traceQueries,
  type TestDatabase,
} from "./testDatabase.ts";

let db: TestDatabase;
beforeEach(async () => {
  db = await openTestDatabase();
});
afterEach(() => closeTestDatabase(db));

const NO_COVER = { thumbPath: null, artworkPath: null, imageUrl: null };
const artist = (name: string) => ({ kind: "artist", name, browseId: null, ...NO_COVER }) as const;
const song = (libraryId: number, title: string): OpenedLibrarySong => ({
  kind: "song",
  source: "library",
  libraryId,
  title,
  artist: "Night Ferry",
  artists: ["Night Ferry"],
  album: null,
  durationMs: 200_000,
  explicit: false,
  videoId: null,
  ...NO_COVER,
});
const names = (list: readonly RecentSearch[] = listRecentSearches(db)): string[] =>
  list.map((entry) =>
    entry.kind === "text"
      ? entry.query
      : entry.result.kind === "artist"
        ? `artist ${entry.result.name}`
        : entry.result.kind,
  );

test("texts and opened results are one list, newest first, read in one statement", () => {
  rememberSearch(db, "Radiohead", 10);
  rememberOpened(db, artist("Night Ferry"), 20);
  assert.deepEqual(names(rememberSearch(db, "Björk", 30)), [
    "Björk",
    "artist Night Ferry",
    "Radiohead",
  ]);
  const { result, queries } = traceQueries(db, () => listRecentSearches(db));
  assert.deepEqual(names(result), ["Björk", "artist Night Ferry", "Radiohead"]);
  assert.equal(queries.length, 1);
  assert.deepEqual(recentTexts(result), ["Björk", "Radiohead"]);
});

test("a row kept again moves up; the others keep their times", () => {
  rememberOpened(db, artist("Night Ferry"), 10);
  rememberSearch(db, "bjork", 20);
  const list = rememberOpened(db, artist("night ferry"), 30);
  assert.deepEqual(names(list), ["artist night ferry", "bjork"]);
  assert.deepEqual(
    list.map(({ at }) => at),
    [30, 20],
  );
  assert.equal(db.select().from(schema.openedResults).all().length, 1);
});

test("removing a row takes that one off and leaves the others as they are", () => {
  rememberSearch(db, "bjork", 10);
  rememberOpened(db, artist("Night Ferry"), 20);
  rememberOpened(db, artist("Glass Tide"), 30);
  const [, ferry, text] = listRecentSearches(db);
  assert.deepEqual(names(removeRecentSearch(db, ferry!)), ["artist Glass Tide", "bjork"]);
  // A second tap on the row finds nothing to remove.
  assert.deepEqual(names(removeRecentSearch(db, ferry!)), ["artist Glass Tide", "bjork"]);
  assert.deepEqual(names(removeRecentSearch(db, text!)), ["artist Glass Tide"]);
});

test("no more than the list holds are stored, of both kinds", () => {
  for (let at = 0; at < 8; at++) {
    rememberSearch(db, `search ${at}`, 2 * at);
    rememberOpened(db, artist(`Artist ${at}`), 2 * at + 1);
  }
  const stored =
    db.select().from(schema.recentSearches).all().length +
    db.select().from(schema.openedResults).all().length;
  assert.equal(stored, RECENT_SEARCHES);
  assert.deepEqual([names()[0], names().at(-1)], ["artist Artist 7", "search 3"]);
});

test("Undo of a clear puts every row back at its time, after those made since", () => {
  rememberSearch(db, "Low Lamp", 1_000);
  rememberOpened(db, artist("Night Ferry"), 2_000);
  rememberSearch(db, "Harbor", 3_000);
  const before = listRecentSearches(db);
  const cleared = clearRecentSearches(db);
  assert.deepEqual(cleared, before);
  assert.deepEqual(listRecentSearches(db), []);
  assert.deepEqual(restoreRecentSearches(db, cleared), before);

  const again = clearRecentSearches(db);
  rememberSearch(db, "low lamp", 9_000);
  assert.deepEqual(names(restoreRecentSearches(db, again)), [
    "low lamp",
    "Harbor",
    "artist Night Ferry",
  ]);
});

test("an opened album keeps each artist it credits, a song the video it came from", () => {
  const id = addTrack(db, {
    title: "Low Lamp",
    artist: "Night Ferry",
    album: "Harbor",
    albumArtist: "Night Ferry",
  });
  db.update(schema.tracks).set({ videoId: "v1" }).where(eq(schema.tracks.id, id)).run();
  const albumId = db.select().from(schema.tracks).where(eq(schema.tracks.id, id)).get()!.albumId;
  const guest = db
    .insert(schema.artists)
    .values({ key: "glass tide", name: "Glass Tide", sort: "glass tide" })
    .returning()
    .get();
  db.insert(schema.albumArtists).values({ albumId, artistId: guest.id, position: 1 }).run();
  const album: OpenedAlbum = {
    kind: "album",
    title: "Harbor",
    artist: "Night Ferry & Glass Tide",
    artists: ["Night Ferry & Glass Tide"],
    year: null,
    songCount: 1,
    libraryId: albumId,
    browseId: null,
    ...NO_COVER,
  };
  const [kept] = rememberOpened(db, album, 1);
  assert.deepEqual(kept, {
    kind: "opened",
    id: 1,
    at: 1,
    result: { ...album, artists: ["Night Ferry", "Glass Tide"] },
  });
  const [last] = rememberOpened(db, song(id, "Low Lamp"), 2);
  assert.equal(last!.kind === "opened" && last!.result.kind === "song", true);
  assert.deepEqual((last as { result: unknown }).result, {
    ...song(id, "Low Lamp"),
    videoId: "v1",
  });
});

test("a result kept again takes nothing from another that has its id by now", () => {
  const id = addTrack(db, { title: "Glass Tide", artist: "Harbor", album: "Glass Tide" });
  db.update(schema.tracks).set({ videoId: "other" }).where(eq(schema.tracks.id, id)).run();
  const [kept] = rememberOpened(db, song(id, "Low Lamp"), 1);
  assert.deepEqual((kept as { result: unknown }).result, song(id, "Low Lamp"));
});

test("the Library never gives a song's, album's or artist's id to another", () => {
  const added = (title: string) => {
    const id = addTrack(db, { title, artist: `${title} Artist`, album: `${title} Album` });
    const row = db.select().from(schema.tracks).where(eq(schema.tracks.id, id)).get()!;
    return [row.id, row.albumId, row.artistId] as const;
  };
  added("Harbor");
  const last = added("Low Lamp");
  // The newest of each leaves, whose ids SQLite would otherwise hand out again.
  db.delete(schema.trackArtists).where(eq(schema.trackArtists.trackId, last[0])).run();
  db.delete(schema.tracks).where(eq(schema.tracks.id, last[0])).run();
  db.delete(schema.albumArtists).where(eq(schema.albumArtists.albumId, last[1])).run();
  db.delete(schema.albums).where(eq(schema.albums.id, last[1])).run();
  db.delete(schema.artists).where(eq(schema.artists.id, last[2])).run();
  const next = added("Glass Tide");
  for (const [at, id] of next.entries()) assert.ok(id > last[at]!, `${id} after ${last[at]}`);
});

test("a song matching reads nothing in is found by its names exactly as written", async () => {
  const put = (title: string, artist: string) =>
    addTrack(db, { title, artist, album: `${artist} ${title}` });
  const divide = put("÷", "Ed Sheeran");
  put("×", "Ed Sheeran");
  put("÷", "Someone");
  const untagged = put("Track 01", "Unknown Artist");
  await backfillRecordingTitles(db);
  const ids = (title: string, artist: string) =>
    selectSongsWritten(db, { title, artist }).map(({ id }) => id);
  assert.deepEqual(ids("÷", "Ed Sheeran"), [divide]);
  assert.deepEqual(ids("Track 01", "Unknown Artist"), [untagged]);
  assert.deepEqual(ids("=", "Ed Sheeran"), []);
});

/** What the release before #2662 runs on its table: its read, and its rewrite for a new search. */
const olderWave = {
  list: (): string[] =>
    db
      .all<{ query: string }>(sql`SELECT query FROM recent_searches ORDER BY searched_at DESC`)
      .map(({ query }) => query),
  remember: (queries: readonly string[], now: number): void => {
    db.run(sql`DELETE FROM recent_searches`);
    for (const [at, query] of queries.entries())
      db.run(sql`INSERT INTO recent_searches (query, searched_at) VALUES (${query}, ${now - at})`);
  },
};

test("an older Wave's texts load, and going back to it loses none of them", () => {
  olderWave.remember(["harbor", "low lamp"], 1_000);
  assert.deepEqual(names(), ["harbor", "low lamp"]);

  rememberOpened(db, artist("Night Ferry"), 2_000);
  rememberSearch(db, "glass tide", 3_000);
  assert.deepEqual(olderWave.list(), ["glass tide", "harbor", "low lamp"]);

  olderWave.remember(["new one", ...olderWave.list()], 4_000);
  assert.deepEqual(names(), ["new one", "glass tide", "harbor", "low lamp", "artist Night Ferry"]);
});

test("a stored result this Wave can't read is left out of the list, and left where it is", () => {
  db.insert(schema.openedResults).values({ result: '{"kind":"planet"}', openedAt: 5 }).run();
  assert.deepEqual(names(rememberSearch(db, "harbor", 10)), ["harbor"]);
  assert.equal(db.select().from(schema.openedResults).all().length, 1);
});
