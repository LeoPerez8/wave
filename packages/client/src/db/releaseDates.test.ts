import { test } from "node:test";
import assert from "node:assert/strict";
import { eq, sql } from "drizzle-orm";
import {
  RELEASE_LOOKUP_VERSION,
  joinArtists,
  readPlaylistYtSong,
  releaseAnswerKey,
  releaseDue,
  typedReleaseDateOf,
  typedReleaseHolds,
  typedReleaseKey,
  type ReleaseAnswer,
  type YtAlbumSong,
} from "@wave/core";
import {
  asyncReadClient,
  addLibrary,
  addMissingSong,
  addTrack,
  closeTestDatabase,
  openTestDatabase,
  traceQueries,
} from "./testDatabase.ts";
import {
  appendPlaylistSongs,
  createPlaylist,
  deletePlaylist,
  removePlaylistItems,
  selectPlaylistEntries,
} from "./playlists.ts";
import { readConnections, replayRead } from "./offThreadReads.ts";
import { releaseAnswers as releaseAnswerRows, tracks } from "./schema.ts";
import { trackQuery } from "./tracks.ts";
import {
  saveReleaseDate,
  saveTypedReleaseDate,
  countStreamedReleaseKeys,
  keepReleaseVideos,
  selectDueStreamedSongs,
  selectUnkeyedReleaseVideos,
  RELEASE_DUE_PAGE,
  deleteReleaseAnswer,
  importReleaseAnswers,
  markReleaseAnswerMigrationComplete,
  releaseAnswerMigrationComplete,
  saveReleaseAnswer,
  selectReleaseAnswer,
  selectReleaseAnswers,
} from "./releaseDates.ts";

test("release-answer migration completion is durable in SQLite", async () => {
  const db = await openTestDatabase();
  try {
    assert.equal(releaseAnswerMigrationComplete(db), false);
    markReleaseAnswerMigrationComplete(db);
    assert.equal(releaseAnswerMigrationComplete(db), true);
  } finally {
    closeTestDatabase(db);
  }
});
test("persists first-release dates but never replaces an original or typed date", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Song" });
  saveReleaseDate(db, id, "1985");
  assert.equal(trackQuery(db).all()[0]?.releaseDate, "1985");
  saveReleaseDate(db, id, "2005");
  assert.equal(trackQuery(db).all()[0]?.releaseDate, "1985");
});
test("a date saved says which file can take it, once", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Song", album: "Album" });
  assert.deepEqual(saveReleaseDate(db, id, "1985-06-21"), { path: "/Music/Album/Song.mp3" });
  assert.equal(saveReleaseDate(db, id, "1985-06-21"), null);
  // A missing song has no file: the date stays in the index.
  const missing = addMissingSong(db, { title: "Elsewhere" });
  assert.deepEqual(saveReleaseDate(db, missing, "1990"), { path: null });
});

test("release answers persist, update, clear, and read a playlist's keys in one off-thread query", async () => {
  const db = await openTestDatabase();
  try {
    const answers = Array.from({ length: 1000 }, (_, i) => ({
      key: `song-${i}`,
      answer: {
        date: i % 2 ? "1985-06" : null,
        source: i % 2 ? ("first-release" as const) : ("failed" as const),
        retryAt: i % 2 ? null : i,
        version: 3,
      },
    }));
    importReleaseAnswers(db, answers);
    saveReleaseAnswer(db, "song-0", { date: "1990", source: "year", retryAt: 123, version: 4 });
    const measured = traceQueries(db, () =>
      selectReleaseAnswers(
        db,
        answers.map(({ key }) => key),
      ),
    );
    assert.equal(measured.queries.length, 1);
    assert.equal(measured.result.length, 1000);
    assert.ok(
      measured.queries.every(({ plan }) =>
        plan.some((line) => /SEARCH .*release_answers.*(PRIMARY KEY|INDEX)/i.test(line)),
      ),
      `expected indexed release answer reads: ${measured.queries.map(({ plan }) => plan.join("; ")).join(" | ")}`,
    );
    const replayed = await replayRead(
      readConnections(async () => asyncReadClient(db)),
      (reader) =>
        selectReleaseAnswers(
          reader,
          answers.map(({ key }) => key),
        ),
      () => performance.now(),
    );
    assert.equal(replayed.statements, 1);
    assert.equal(replayed.value.length, 1000);
    assert.deepEqual(measured.result.find(({ key }) => key === "song-0")?.answer, {
      date: "1990",
      source: "year",
      retryAt: 123,
      version: 4,
    });
    saveReleaseAnswer(db, "song-0", { date: "1990", source: "year", retryAt: 123 });
    assert.deepEqual(selectReleaseAnswers(db, ["song-0"])[0]?.answer, {
      date: "1990",
      source: "year",
      retryAt: 123,
    });
    deleteReleaseAnswer(db, "song-0");
    assert.equal(selectReleaseAnswers(db, ["song-0"]).length, 0);
  } finally {
    closeTestDatabase(db);
  }
});

test("an answer keeps its failures in a row until a request answers (#2712)", async () => {
  const db = await openTestDatabase();
  const failed = { date: null, source: "failed", retryAt: 1, version: 3, failures: 2 } as const;
  const found = { date: "1990", source: "first-release", retryAt: null, version: 3 } as const;
  for (const answer of [failed, found]) {
    saveReleaseAnswer(db, "song", answer);
    assert.deepEqual(selectReleaseAnswer(db, "song"), answer);
    assert.deepEqual(selectReleaseAnswers(db, ["song"]), [{ key: "song", answer }]);
  }
});

test("legacy imports are idempotent and never replace an already saved answer", async () => {
  const db = await openTestDatabase();
  try {
    saveReleaseAnswer(db, "song", { date: "1990", source: "year", retryAt: null });
    importReleaseAnswers(db, [
      { key: "song", answer: { date: "1985", source: "first-release", retryAt: null } },
      { key: "other", answer: { date: null, source: "failed", retryAt: 99 } },
    ]);
    importReleaseAnswers(db, [
      { key: "song", answer: { date: "1985", source: "first-release", retryAt: null } },
    ]);
    assert.deepEqual(
      selectReleaseAnswers(db, ["song", "other"]).sort((a, b) => a.key.localeCompare(b.key)),
      [
        { key: "other", answer: { date: null, source: "failed", retryAt: 99 } },
        { key: "song", answer: { date: "1990", source: "year", retryAt: null } },
      ],
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("a first start after an update moves thousands of legacy answers in one statement (#2397)", async () => {
  const db = await openTestDatabase();
  try {
    const answers = Array.from({ length: 5000 }, (_, i) => ({
      key: `song-${i}`,
      answer:
        i % 3 === 0
          ? { date: "1985-06", source: "first-release" as const, retryAt: null, version: 2 }
          : { date: null, source: "failed" as const, retryAt: 1_000 + i },
    }));
    const measured = traceQueries(db, () => importReleaseAnswers(db, answers));
    assert.equal(measured.queries.length, 1);
    assert.deepEqual(selectReleaseAnswers(db, ["song-0", "song-1"]), [
      {
        key: "song-0",
        answer: { date: "1985-06", source: "first-release", retryAt: null, version: 2 },
      },
      { key: "song-1", answer: { date: null, source: "failed", retryAt: 1001 } },
    ]);
    assert.equal(
      selectReleaseAnswers(
        db,
        answers.map(({ key }) => key),
      ).length,
      5000,
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("an imported answer keeps every column of the schema's release answers", async () => {
  // The import writes its rows in one SQL statement; a column added to the schema and missed
  // there would come back empty here.
  const db = await openTestDatabase();
  try {
    importReleaseAnswers(db, [
      {
        key: "song",
        answer: { date: "1985-06-02", source: "album", retryAt: 1234, version: 3, failures: 2 },
      },
    ]);
    assert.deepEqual(db.select().from(releaseAnswerRows).all(), [
      { key: "song", date: "1985-06-02", source: "album", retryAt: 1234, version: 3, failures: 2 },
    ]);
  } finally {
    closeTestDatabase(db);
  }
});

test("a typed date replaces the song's date, and clearing it leaves none for the lookup", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Song", album: "Album" });
  saveReleaseDate(db, id, "2005");
  assert.deepEqual(saveTypedReleaseDate(db, id, "1985-06"), {
    path: "/Music/Album/Song.mp3",
    before: "2005",
  });
  assert.equal(trackQuery(db).all()[0]?.releaseDate, "1985-06");
  // A lookup finishing later doesn't replace it.
  assert.equal(saveReleaseDate(db, id, "1990"), null);
  assert.equal(trackQuery(db).all()[0]?.releaseDate, "1985-06");
  assert.deepEqual(saveTypedReleaseDate(db, id, null), {
    path: "/Music/Album/Song.mp3",
    before: "1985-06",
  });
  assert.equal(trackQuery(db).all()[0]?.releaseDate, null);
  assert.deepEqual(saveReleaseDate(db, id, "1984"), { path: "/Music/Album/Song.mp3" });
  // A missing song keeps it in the index alone; a song that's gone takes nothing.
  const missing = addMissingSong(db, { title: "Elsewhere" });
  assert.deepEqual(saveTypedReleaseDate(db, missing, "1990"), { path: null, before: null });
  assert.equal(saveTypedReleaseDate(db, 999, "1990"), null);
});

const streamedSong = (
  videoId: string,
  title: string,
  artworkUrl: string | null = null,
  album = "Album",
) => ({
  source: "stream" as const,
  song: {
    videoId,
    title,
    artists: ["Artist"],
    album,
    albumId: "MPRE_1",
    durationMs: 210_000,
    artworkUrl,
    explicit: false,
  },
});

test("the videos to key are the distinct undated streamed entries, read by index", async () => {
  const db = await openTestDatabase();
  try {
    addLibrary(db, { tracks: 50, artists: 5, albums: 10 });
    const libraryTrack = addTrack(db, { title: "Local Only", album: "Album", artist: "Artist" });
    const datedTrack = addTrack(db, { title: "Already Dated", album: "Album", artist: "Artist" });
    db.update(tracks)
      .set({ videoId: "vid-dated", releaseDate: "1999-05-01" })
      .where(eq(tracks.id, datedTrack))
      .run();
    const undatedTrack = addTrack(db, { title: "Still Undated", album: "Album", artist: "Artist" });
    db.update(tracks).set({ videoId: "vid-undated" }).where(eq(tracks.id, undatedTrack)).run();

    const p1 = createPlaylist(
      db,
      "First",
      [
        { source: "library", trackId: libraryTrack },
        streamedSong("vid-a", "Stream A"),
        streamedSong("vid-b", "Stream B"),
        streamedSong("vid-dated", "Already Dated"),
        streamedSong("vid-undated", "Still Undated"),
        {
          source: "unsearched",
          song: {
            title: "Unsearched",
            artists: ["Artist"],
            album: null,
            durationMs: null,
            artworkUrl: null,
          },
        },
        {
          source: "unavailable",
          song: {
            title: "Unavailable",
            artists: ["Artist"],
            album: null,
            durationMs: null,
            artworkUrl: null,
            reason: "notFound",
          },
        },
      ],
      1,
    );
    // Duplicate across playlists (including differing artworkUrl) and a removed item.
    const p2 = createPlaylist(
      db,
      "Second",
      [
        streamedSong("vid-a", "Stream A", "https://example.com/other.jpg"),
        streamedSong("vid-removed", "Removed Stream"),
      ],
      2,
    );
    // Remove vid-removed from p2 and add vid-c.
    const added = appendPlaylistSongs(db, p2.playlistId, [streamedSong("vid-c", "Temp")], 3);
    assert.equal(added.added, 1);
    // Delete a third playlist completely: its streamed songs must not be returned.
    const p3 = createPlaylist(db, "Deleted", [streamedSong("vid-deleted-pl", "Gone Playlist")], 4);
    deletePlaylist(db, p3.playlistId, 5);
    // Mark vid-removed deleted via removePlaylistItems.
    const p2Entries = selectPlaylistEntries(db, p2.playlistId);
    const toRemove = p2Entries.find(
      (entry) => entry.source === "stream" && entry.song.videoId === "vid-removed",
    )!;
    removePlaylistItems(db, p2.playlistId, [toRemove.itemId], 6);

    assert.ok(p1.playlistId > 0);
    const measured = traceQueries(db, () => selectUnkeyedReleaseVideos(db, ""));
    assert.equal(measured.queries.length, 1);
    assert.ok(
      measured.queries[0]!.plan.some((line) => line.includes("playlist_items_video_idx")),
      `expected playlist_items_video_idx in plan: ${measured.queries[0]!.plan.join("; ")}`,
    );
    assert.deepEqual(
      measured.result.map(({ video }) => video),
      ["vid-a", "vid-b", "vid-c", "vid-undated"],
    );
  } finally {
    closeTestDatabase(db);
  }
});

const asReleaseSong = (song: YtAlbumSong) => ({
  title: song.title,
  artist: joinArtists(song.artists),
  album: song.album,
});
const keyOf = (song: YtAlbumSong) => releaseAnswerKey(asReleaseSong(song));
const NONE = typedReleaseHolds({});

/** Keys every video as the app does, a page at a time; how many it keyed. */
const keyVideos = (db: Parameters<typeof keepReleaseVideos>[0]): number => {
  let keyed = 0;
  for (let after = ""; ;) {
    const page = selectUnkeyedReleaseVideos(db, after);
    if (page.length === 0) return keyed;
    keepReleaseVideos(
      db,
      page.map(({ video, entry, song }) =>
        song === null || song.title.trim() === ""
          ? { video, entry, key: null, typedKey: null }
          : { video, entry, key: keyOf(song), typedKey: typedReleaseKey(asReleaseSong(song)) },
      ),
    );
    keyed += page.length;
    after = page.at(-1)!.video;
  }
};

/** Every due song, page after page. */
const dueSongs = (db: Parameters<typeof keepReleaseVideos>[0], now: number, typed = NONE) => {
  const songs: YtAlbumSong[] = [];
  let nextAt: number | null = null;
  for (let after: string | null = ""; after !== null;) {
    const page = selectDueStreamedSongs(db, { now, after, typed });
    songs.push(...page.songs);
    ({ after, nextAt } = page);
  }
  return { songs, nextAt };
};

test("SQLite finds the songs, progress and next retry that reading every song found", async () => {
  const db = await openTestDatabase();
  try {
    let seed = 2735;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const now = 1_000_000;
    const sources = ["first-release", "year", "album", "unknown", "failed"] as const;
    const entries = (from: number, count: number) =>
      Array.from({ length: count }, (_, i) => {
        const id = from + i;
        // Some videos are the same recording, one key between them, and some repeat.
        return streamedSong(
          `v${id - (random(9) === 0 ? 1 : 0)}`,
          id % 50 === 7 ? " " : `Song ${id % 400}`,
          null,
          id % 3 === 0 ? "Other Album" : "Album",
        );
      });
    createPlaylist(db, "One", entries(0, 700), 1);
    createPlaylist(db, "Two", entries(500, 300), 2);
    const gone = createPlaylist(db, "Gone", entries(2000, 40), 3);
    deletePlaylist(db, gone.playlistId, 4);
    for (let i = 0; i < 40; i++) {
      const id = addTrack(db, { title: `Dated ${i}`, album: "Album", artist: "Artist" });
      db.update(tracks)
        .set({ videoId: `v${i * 7}`, releaseDate: i % 2 === 0 ? "1999" : null })
        .where(eq(tracks.id, id))
        .run();
    }
    db.run(sql`UPDATE playlist_items SET yt_song = 'broken' WHERE id = 5`);
    const stored = new Map<string, ReleaseAnswer>();
    for (let i = 0; i < 400; i++) {
      if (random(3) === 0) continue;
      const source = sources[random(sources.length)]!;
      const answer: ReleaseAnswer = {
        source,
        date: source === "unknown" || source === "failed" ? null : "2001",
        retryAt: source === "first-release" ? null : now - 500 + random(1000),
        ...(random(4) === 0 ? {} : { version: RELEASE_LOOKUP_VERSION - random(2) }),
      };
      const key = releaseAnswerKey({ title: `Song ${i}`, artist: "Artist" });
      stored.set(key, answer);
      saveReleaseAnswer(db, key, answer);
    }
    // Dates typed for one album's copy, for a copy with no album, and for a song nobody has.
    const typed: Record<string, string> = {};
    for (let i = 0; i < 400; i += 5)
      typed[
        typedReleaseKey({
          title: `Song ${i}`,
          artist: "Artist",
          album: i % 2 === 0 ? "Album" : null,
        })
      ] = "1984";
    const besides = [...stored.keys()].slice(0, 20);
    /** The rule before: every undated streamed song read, keyed and judged in JS. */
    const before = () => {
      const rows = db.all<{ yt: string }>(sql`
        SELECT yt_song AS yt, max(pi.id) FROM playlist_items pi JOIN playlists p ON p.id = pi.playlist_id
        WHERE json_valid(yt_song) AND NOT pi.deleted AND NOT p.deleted
          AND NOT EXISTS (SELECT 1 FROM tracks t WHERE t.release_date IS NOT NULL
            AND t.video_id = json_extract(yt_song, '$.videoId'))
        GROUP BY json_extract(yt_song, '$.videoId')`);
      const songs = rows.map(({ yt }) => readPlaylistYtSong(yt)!);
      // A song with no title is never asked about, so it isn't counted either.
      const named = songs.filter((song) => song.title.trim() !== "");
      const judging = named.map((song) => {
        const key = keyOf(song);
        const answer = stored.get(key) ?? null;
        return {
          song,
          key,
          answer,
          held: typedReleaseDateOf(typed, asReleaseSong(song)),
        };
      });
      const judged = judging.map((row) => ({
        ...row,
        due: releaseDue(asReleaseSong(row.song), row.held, row.answer, now),
      }));
      const waits = judged.flatMap(({ due, held, answer }) =>
        due || held !== null || answer === null || answer.retryAt === null ? [] : [answer.retryAt],
      );
      const other = judged.filter(({ key }) => !besides.includes(key));
      return {
        due: judged.filter(({ due }) => due).map(({ song }) => song),
        nextAt: waits.length === 0 ? null : Math.min(...waits),
        total: new Set(other.map(({ key }) => key)).size,
        settled: new Set(
          other
            .filter(({ key }) => !other.some((row) => row.due && row.key === key))
            .map(({ key }) => key),
        ).size,
      };
    };
    const check = () => {
      const expected = before();
      const { songs, nextAt } = dueSongs(db, now, typedReleaseHolds(typed));
      assert.deepEqual(songs, expected.due);
      assert.equal(nextAt, expected.nextAt);
      assert.deepEqual(
        countStreamedReleaseKeys(db, {
          now,
          besides: JSON.stringify(besides),
          typed: typedReleaseHolds(typed),
        }),
        {
          total: expected.total,
          settled: expected.settled,
        },
      );
    };
    assert.ok(before().due.length > 50 && before().settled > 50);
    assert.ok(keyVideos(db) > RELEASE_DUE_PAGE);
    check();
    assert.equal(keyVideos(db), 0, "a keyed video isn't read again");
    // A new entry of a known video, a removed one and one renamed in place are keyed again alone.
    const added = createPlaylist(db, "Three", [streamedSong("v20", "Other")], 5);
    db.run(sql`UPDATE playlist_items SET yt_song = json_set(yt_song, '$.title', 'Renamed')
      WHERE id = (SELECT max(id) FROM playlist_items WHERE json_valid(yt_song)
        AND json_extract(yt_song, '$.videoId') = 'v30')`);
    assert.equal(keyVideos(db), 2);
    check();
    deletePlaylist(db, added.playlistId, 6);
    assert.equal(keyVideos(db), 1);
    check();
  } finally {
    closeTestDatabase(db);
  }
});

test("a first lookup's due songs come a page at a time, each once", async () => {
  const db = await openTestDatabase();
  try {
    const count = RELEASE_DUE_PAGE * 2 + 3;
    createPlaylist(
      db,
      "Large",
      Array.from({ length: count }, (_, i) => streamedSong(`v${i}`, `Song ${i}`)),
      1,
    );
    keyVideos(db);
    assert.equal(
      selectDueStreamedSongs(db, { now: 1, after: "", typed: NONE }).songs.length,
      RELEASE_DUE_PAGE,
    );
    assert.equal(new Set(dueSongs(db, 1).songs.map((song) => song.videoId)).size, count);
  } finally {
    closeTestDatabase(db);
  }
});

test("thousands of stored answers are read in one statement", async () => {
  const db = await openTestDatabase();
  try {
    const keys = Array.from({ length: 3_000 }, (_, i) => `key-${i}`);
    importReleaseAnswers(
      db,
      keys.map((key) => ({
        key,
        answer: { date: "2001", source: "year", retryAt: 1, version: 3 },
      })),
    );
    const { value, statements } = await replayRead(
      readConnections(async () => asyncReadClient(db)),
      (reader) => selectReleaseAnswers(reader, [...keys, "absent"]),
      () => performance.now(),
    );
    assert.equal(statements, 1);
    assert.equal(value.length, keys.length);
    assert.deepEqual(value.find(({ key }) => key === "key-7")?.answer, {
      date: "2001",
      source: "year",
      retryAt: 1,
      version: 3,
    });
  } finally {
    closeTestDatabase(db);
  }
});
