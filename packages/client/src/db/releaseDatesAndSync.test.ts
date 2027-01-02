/// <reference types="node" />
/**
 * Where the release date lookup (#2735), a sync's song list (#2734) and Home's kept rows (#2705)
 * meet: a date the lookup finds is a song change a sync must see, its own bookkeeping isn't, and
 * a phone gets all three's tables with its Library as it was.
 */
import assert from "node:assert/strict";
import { test } from "node:test";

import { keepSame } from "@wave/core";
import { sql } from "drizzle-orm";

import { mixPlaylistedRowsOf } from "./mixInputs.ts";
import migrations from "./migrations.ts";
import { recordPlay } from "./playHistory.ts";
import { linkPlaylistItemSongs } from "./playlistItemSongs.ts";
import { createPlaylist } from "./playlists.ts";
import {
  importReleaseAnswers,
  keepReleaseVideos,
  saveReleaseAnswer,
  saveReleaseDate,
  saveTypedReleaseDate,
  selectReleaseAnswers,
  selectUnkeyedReleaseVideos,
} from "./releaseDates.ts";
import { linkSongs } from "./songs.ts";
import { mHomeFollowRevision } from "./homeFollowRevision.ts";
import { mLibraryCleanup } from "./libraryCleanup.ts";
import { mSongListRevision, settleSongList, songListDue } from "./songListRevision.ts";
import {
  addTrack,
  closeTestDatabase,
  migrateTestDatabase,
  openTestDatabase,
  star,
  type TestDatabase,
} from "./testDatabase.ts";
import { trackQuery } from "./tracks.ts";

const streamed = (videoId: string, title: string) => ({
  source: "stream" as const,
  song: {
    videoId,
    title,
    artists: ["Artist"],
    album: "Album",
    albumId: null,
    durationMs: 210_000,
    artworkUrl: null,
    explicit: false,
  },
});

/** Two files and a playlist of one of them and two streamed songs. */
const seed = (db: TestDatabase) => {
  const first = addTrack(db, { title: "First", album: "Album", genre: "Rock", addedAt: 10 });
  const second = addTrack(db, { title: "Second", album: "Other", addedAt: 20 });
  const { playlistId } = createPlaylist(
    db,
    "Night",
    [{ source: "library", trackId: first }, streamed("v-one", "One"), streamed("v-two", "Two")],
    100,
  );
  return { first, second, playlistId };
};

const asked = { asked: true, release: "1" };

/** Settles the song list, runs [write] and says whether a sync has to go over the list again. */
const makesDue = (db: TestDatabase, write: () => void): boolean => {
  const mark = songListDue(db, asked);
  if (mark !== null) settleSongList(db, mark);
  assert.equal(songListDue(db, asked), null);
  write();
  return songListDue(db, asked) !== null;
};

test("a date the lookup or the owner gives a file brings a sync back to the song list, the lookup's own notes don't", async () => {
  const db = await openTestDatabase();
  try {
    const { first, second } = seed(db);
    assert.equal(
      makesDue(db, () => saveReleaseDate(db, first, "1999")),
      true,
      "found",
    );
    assert.equal(
      makesDue(db, () => saveReleaseDate(db, first, "2001")),
      false,
      "already dated",
    );
    assert.equal(
      makesDue(db, () => saveTypedReleaseDate(db, second, "1985")),
      true,
      "typed",
    );
    assert.equal(
      makesDue(db, () => saveTypedReleaseDate(db, second, "1985")),
      false,
      "the same",
    );
    assert.equal(
      makesDue(db, () => saveTypedReleaseDate(db, second, null)),
      true,
      "cleared",
    );

    const answer = { date: null, source: "failed", retryAt: 1, version: 3, failures: 2 } as const;
    assert.equal(
      makesDue(db, () => saveReleaseAnswer(db, "one", answer)),
      false,
    );
    assert.equal(
      makesDue(db, () => importReleaseAnswers(db, [{ key: "two", answer }])),
      false,
    );
    const videos = selectUnkeyedReleaseVideos(db, "");
    assert.equal(videos.length, 2);
    const keyed = videos.map(({ video, entry }) => ({
      video,
      entry,
      key: video,
      typedKey: video,
    }));
    assert.equal(
      makesDue(db, () => keepReleaseVideos(db, keyed)),
      false,
    );
    const renames = () =>
      db.run(sql`UPDATE playlist_items SET yt_song = json_set(yt_song, '$.title', 'Uno')
        WHERE json_extract(yt_song, '$.videoId') = 'v-one'`);
    assert.equal(makesDue(db, renames), false);
    assert.equal(selectUnkeyedReleaseVideos(db, "").length, 1, "the renamed entry is keyed again");
  } finally {
    closeTestDatabase(db);
  }
});

const names = (db: TestDatabase, type: "table" | "trigger" | "index") =>
  db
    .all<{ name: string }>(
      sql`SELECT name FROM sqlite_master WHERE type = ${type} AND name NOT LIKE 'sqlite_%' ORDER BY name`,
    )
    .map(({ name }) => name);

const triggersOf = (db: TestDatabase, prefix: string) =>
  names(db, "trigger").filter((name) => name.startsWith(prefix));

test("an install at 2.23.3's last migration gets these with its Library, answers and history as they were", async () => {
  // `migrateDatabase` skips a migration no later than the last applied one.
  const times = migrations.journal.entries.map(({ when }) => when);
  assert.ok(times.every((when, at) => at === 0 || when > times[at - 1]!));

  const db = await openTestDatabase({ through: "0102_sent_with_song" });
  try {
    const { first, second } = seed(db);
    star(db, second, 50);
    recordPlay(db, {
      trackId: String(first),
      context: null,
      startedAt: 1_000,
      listenedMs: 180_000,
      durationMs: 200_000,
      endReason: "completed",
      counted: true,
      source: "phone",
    });
    db.run(sql`INSERT INTO release_answers (key, date, source, retry_at, version)
      VALUES ('kept', '1991', 'year', 7, 3)`);
    db.run(sql`INSERT INTO account_songs (recording_key, song, changed_at, phone_id, pushed)
      VALUES ('elsewhere', '{}', 5, 'other', 1)`);
    // As the app leaves them, so the update has no song left to link.
    linkSongs(db);
    linkPlaylistItemSongs(db);
    const tables = names(db, "table").filter((name) => name !== "__drizzle_migrations");
    const rows = () =>
      Object.fromEntries(
        tables.map((table) => [
          table,
          db
            .all<Record<string, unknown>>(sql.raw(`SELECT * FROM "${table}"`))
            .map(({ failures: _added, ...row }) => JSON.stringify(row))
            .toSorted(),
        ]),
      );
    const before = rows();
    for (const table of ["tracks", "playlist_items", "play_events", "song_stars", "account_songs"])
      assert.ok(before[table]!.length > 0, table);
    const triggers = names(db, "trigger");

    await migrateTestDatabase(db);

    assert.deepEqual(rows(), before);
    assert.deepEqual(
      names(db, "table").filter(
        (name) => !tables.includes(name) && name !== "__drizzle_migrations",
      ),
      [
        "brazilian_funk_artists",
        "brazilian_funk_songs",
        "fix_attempts",
        "funk_genre_names",
        "genre_artist_answers",
        "genre_changes",
        "genre_pairs",
        "home_follow_state",
        "library_cleanup",
        "playlist_timeline_actions",
        "playlist_timeline_cursors",
        "playlist_timeline_hidden",
        "playlist_timeline_items",
        "release_videos",
        "removed_playlist_images",
        "song_list_state",
        "track_genre_decisions",
      ],
    );
    assert.deepEqual(
      triggers.filter((name) => !names(db, "trigger").includes(name)),
      [],
    );
    // Every one of the song list's and the clean-up's and Home's triggers stands after the last migration.
    for (const [prefix, migration] of [
      ["song_list_", mSongListRevision],
      ["library_cleanup_", mLibraryCleanup],
      ["home_follow_", mHomeFollowRevision],
    ] as const)
      assert.equal(triggersOf(db, prefix).length, migration.match(/CREATE TRIGGER/gu)?.length);
    assert.deepEqual(db.all(sql`PRAGMA foreign_key_check`), []);
    assert.deepEqual(db.all(sql`PRAGMA integrity_check`), [{ integrity_check: "ok" }]);

    assert.deepEqual(selectReleaseAnswers(db, ["kept"]), [
      { key: "kept", answer: { date: "1991", source: "year", retryAt: 7, version: 3 } },
    ]);
    assert.equal(selectUnkeyedReleaseVideos(db, "").length, 2);
    // The first sync after the update goes over the song list, whatever asks for it.
    assert.notEqual(songListDue(db, { asked: false, release: "1" }), null);
    assert.equal(
      makesDue(db, () => saveReleaseDate(db, first, "1999")),
      true,
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("Home's kept rows change with what the lookup and the mixes' read changed, and only there", async () => {
  const db = await openTestDatabase();
  try {
    const { first, playlistId } = seed(db);
    const songs = () => trackQuery(db).all();
    const drawn = songs();
    assert.equal(drawn.length, 2);
    const found = { date: "1999", source: "year", retryAt: 1, version: 3 } as const;
    saveReleaseAnswer(db, "one", found);
    assert.equal(keepSame(drawn, songs()), drawn, "an answer changes no row");
    saveReleaseDate(db, first, "1999");
    const kept = keepSame(drawn, songs());
    assert.deepEqual(kept, songs());
    const same = drawn.filter((row) => kept.includes(row));
    assert.deepEqual(
      same.map((row) => row.title),
      ["Second"],
      "the dated song's row alone is new",
    );

    // The mixes' entries now come out of JSON blocks: fresh objects, still equal when unchanged.
    const mixed = () => mixPlaylistedRowsOf(db, [playlistId]);
    const listed = mixed();
    assert.equal(listed.length, 2);
    assert.equal(keepSame(listed, mixed()), listed);
    db.run(sql`UPDATE playlist_items SET yt_song = json_set(yt_song, '$.title', 'Dos')
      WHERE playlist_id = ${playlistId} AND json_extract(yt_song, '$.videoId') = 'v-two'`);
    const renamed = keepSame(listed, mixed());
    assert.equal(renamed[0], listed[0]);
    assert.notEqual(renamed[1], listed[1]);
    assert.deepEqual(renamed, mixed());
  } finally {
    closeTestDatabase(db);
  }
});
