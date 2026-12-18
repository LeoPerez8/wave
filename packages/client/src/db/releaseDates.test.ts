import { test } from "node:test";
import assert from "node:assert/strict";
import { eq } from "drizzle-orm";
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
import { readConnections, replayRead, yieldReplaysWith } from "./offThreadReads.ts";
import { releaseAnswers as releaseAnswerRows, tracks } from "./schema.ts";
import { trackQuery } from "./tracks.ts";
import {
  saveReleaseDate,
  saveTypedReleaseDate,
  selectUndatedStreamedPlaylistSongs,
  deleteReleaseAnswer,
  importReleaseAnswers,
  markReleaseAnswerMigrationComplete,
  releaseAnswerMigrationComplete,
  saveReleaseAnswer,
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
    assert.equal(measured.queries.length, 2);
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
    assert.equal(replayed.statements, 2);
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
        answer: { date: "1985-06-02", source: "first-release", retryAt: 1234, version: 3 },
      },
    ]);
    assert.deepEqual(db.select().from(releaseAnswerRows).all(), [
      { key: "song", date: "1985-06-02", source: "first-release", retryAt: 1234, version: 3 },
    ]);
  } finally {
    closeTestDatabase(db);
  }
});

test("a typed date replaces the song's date, and clearing it leaves none for the lookup", async () => {
  const db = await openTestDatabase();
  const id = addTrack(db, { title: "Song", album: "Album" });
  saveReleaseDate(db, id, "2005");
  assert.deepEqual(saveTypedReleaseDate(db, id, "1985-06"), { path: "/Music/Album/Song.mp3" });
  assert.equal(trackQuery(db).all()[0]?.releaseDate, "1985-06");
  // A lookup finishing later doesn't replace it.
  assert.equal(saveReleaseDate(db, id, "1990"), null);
  assert.equal(trackQuery(db).all()[0]?.releaseDate, "1985-06");
  assert.deepEqual(saveTypedReleaseDate(db, id, null), { path: "/Music/Album/Song.mp3" });
  assert.equal(trackQuery(db).all()[0]?.releaseDate, null);
  assert.deepEqual(saveReleaseDate(db, id, "1984"), { path: "/Music/Album/Song.mp3" });
  // A missing song keeps it in the index alone; a song that's gone takes nothing.
  const missing = addMissingSong(db, { title: "Elsewhere" });
  assert.deepEqual(saveTypedReleaseDate(db, missing, "1990"), { path: null });
  assert.equal(saveTypedReleaseDate(db, 999, "1990"), null);
});

const streamedSong = (videoId: string, title: string, artworkUrl: string | null = null) => ({
  source: "stream" as const,
  song: {
    videoId,
    title,
    artists: ["Artist"],
    album: "Album",
    albumId: "MPRE_1",
    durationMs: 210_000,
    artworkUrl,
    explicit: false,
  },
});

test("a large streamed playlist decodes its stored JSON over multiple replay turns", async () => {
  const db = await openTestDatabase();
  try {
    const entries = Array.from({ length: 260 }, (_, i) => streamedSong("v" + i, "Song " + i));
    createPlaylist(db, "Large", entries, 1);
    let turns = 0,
      time = 0;
    yieldReplaysWith(async () => {
      turns++;
    });
    const replayed = await replayRead(
      readConnections(async () => asyncReadClient(db)),
      selectUndatedStreamedPlaylistSongs,
      () => ++time,
    );
    assert.equal(replayed.statements, 1);
    assert.equal(replayed.value.length, entries.length);
    assert.ok(turns > 1);
  } finally {
    yieldReplaysWith(() => new Promise((resolve) => setTimeout(resolve, 0)));
    closeTestDatabase(db);
  }
});
test("selectUndatedStreamedPlaylistSongs reads distinct undated streamed entries in one indexed SQL query", async () => {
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
    const measured = traceQueries(db, () => selectUndatedStreamedPlaylistSongs(db));
    assert.equal(measured.queries.length, 1);
    assert.ok(
      measured.queries[0]!.plan.some((line) => line.includes("playlist_items_video_idx")),
      `expected playlist_items_video_idx in plan: ${measured.queries[0]!.plan.join("; ")}`,
    );
    assert.deepEqual(measured.result.map((song) => song.videoId).sort(), [
      "vid-a",
      "vid-b",
      "vid-c",
      "vid-undated",
    ]);
  } finally {
    closeTestDatabase(db);
  }
});
