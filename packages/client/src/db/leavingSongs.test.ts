/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { sql } from "drizzle-orm";

import { creditSplits } from "./credits.ts";
import { selectLeavingSong, selectLeavingSongs } from "./leavingSong.ts";
import { selectFavoritesWithoutFile } from "./favoritesWithoutFile.ts";
import { filesGone, removeSongs } from "./missingSongs.ts";
import { selectFavoriteTrackIds, setFavorites } from "./playHistory.ts";
import { linkSongs } from "./songs.ts";
import {
  createPlaylist,
  deletePlaylist,
  linkPlaylistEntries,
  removePlaylistItems,
  selectPlaylistEntries,
  selectInPlaylists,
  selectPlaylistGraveyard,
} from "./playlists.ts";
import {
  addTrack,
  closeTestDatabase,
  migrateTestDatabase,
  openTestDatabase,
  type TestDatabase,
} from "./testDatabase.ts";

const LUCKY = { title: "Lucky", artist: "Radiohead", album: "OK Computer", durationMs: 259_000 };
const AIRBAG = { title: "Airbag", artist: "Radiohead", album: "OK Computer", durationMs: 284_000 };

const names = (db: TestDatabase, type: "index" | "trigger") =>
  db
    .all<{ name: string }>(
      sql`SELECT name FROM sqlite_master WHERE type = ${type} AND tbl_name = 'playlist_items'
        ORDER BY name`,
    )
    .map((row) => row.name);

describe("migration 0056", () => {
  test("playlist entries no longer go with their Library song, and keep everything else", async () => {
    const db = await openTestDatabase({ through: "0055_dismissed_follow_suggestions" });
    try {
      const lucky = addTrack(db, LUCKY);
      const airbag = addTrack(db, AIRBAG);
      const { playlistId } = createPlaylist(
        db,
        "Night",
        [
          { source: "library", trackId: airbag },
          { source: "library", trackId: lucky },
        ],
        100,
      );
      // The newest entry was deleted before the update: no entry takes its id again.
      const gone = createPlaylist(db, "Gone", [{ source: "library", trackId: lucky }], 100);
      db.run(sql`DELETE FROM playlists WHERE id = ${gone.playlistId}`);
      const highest = db.get<{ seq: number }>(
        sql`SELECT seq FROM sqlite_sequence WHERE name = 'playlist_items'`,
      )?.seq;
      const before = selectPlaylistEntries(db, playlistId);
      const rows = db.all<Record<string, unknown>>(sql`SELECT * FROM playlist_items ORDER BY id`);
      const indexes = names(db, "index");
      const triggers = names(db, "trigger");

      await migrateTestDatabase(db);

      assert.deepEqual(selectPlaylistEntries(db, playlistId), before);
      // Migrations 0073 and 0087 add the match title and the song later (#1661, #2475); 0056
      // keeps every other column.
      assert.deepEqual(
        db
          .all<Record<string, unknown>>(sql`SELECT * FROM playlist_items ORDER BY id`)
          .map(({ match_title: _later, song_id: _song, ...row }) => row),
        rows.map(({ match_title: _later, song_id: _song, ...row }) => row),
      );
      // Migrations 0059, 0073 and 0087 add their own index later; 0056 keeps the ones the table had.
      const later = [
        "playlist_items_listed_title_idx",
        "playlist_items_match_title_idx",
        "playlist_items_song_idx",
      ];
      assert.deepEqual(
        names(db, "index").filter((name) => !later.includes(name)),
        indexes,
      );
      assert.deepEqual(
        names(db, "trigger").filter(
          (name) =>
            name !== "playlist_items_match_title_stale" &&
            name !== "release_videos_stale" &&
            !name.startsWith("playlist_item_song_"),
        ),
        triggers,
      );
      const keys = db.all<{ from: string; table: string; on_delete: string }>(
        sql`SELECT "from", "table", on_delete FROM pragma_foreign_key_list('playlist_items')
          ORDER BY "from"`,
      );
      assert.deepEqual(
        keys.map((key) => [key.from, key.table, key.on_delete]),
        [
          ["playlist_id", "playlists", "CASCADE"],
          ["track_id", "tracks", "NO ACTION"],
        ],
      );
      const added = createPlaylist(db, "Later", [{ source: "library", trackId: lucky }], 200);
      const [entry] = selectPlaylistEntries(db, added.playlistId);
      assert.ok(entry !== undefined && highest !== undefined && entry.itemId > highest);
    } finally {
      closeTestDatabase(db);
    }
  });
});

/** [playlistId]'s entries as the page lists them: a Library song's title, or the song a song without a file is. */
const entriesOf = (db: TestDatabase, playlistId: number) =>
  selectPlaylistEntries(db, playlistId).map((entry) =>
    entry.source === "library"
      ? { source: entry.source, title: entry.track.title, addedAt: entry.addedAt }
      : { source: entry.source, song: entry.song, addedAt: entry.addedAt },
  );

const luckyEntry = {
  title: "Lucky",
  artists: ["Radiohead"],
  album: "OK Computer",
  durationMs: 259_000,
  artworkUrl: null,
};

describe("a song leaving the Library", () => {
  test("Delete keeps its entries in every playlist, in place, as an unsearched entry of what the Library knew", async () => {
    const db = await openTestDatabase();
    try {
      const splits = creditSplits();
      const lucky = addTrack(db, LUCKY);
      const airbag = addTrack(db, AIRBAG);
      const night = createPlaylist(
        db,
        "Night",
        [
          { source: "library", trackId: lucky },
          { source: "library", trackId: airbag },
        ],
        100,
      ).playlistId;
      const drive = createPlaylist(
        db,
        "Drive",
        [
          { source: "library", trackId: airbag },
          { source: "library", trackId: lucky },
        ],
        200,
      ).playlistId;
      setFavorites(db, [lucky], true, 300);

      removeSongs(db, splits, [lucky], 1_000);

      assert.deepEqual(entriesOf(db, night), [
        { source: "unsearched", song: luckyEntry, addedAt: 100 },
        { source: "library", title: "Airbag", addedAt: 100 },
      ]);
      assert.deepEqual(entriesOf(db, drive), [
        { source: "library", title: "Airbag", addedAt: 200 },
        { source: "unsearched", song: luckyEntry, addedAt: 200 },
      ]);
      // Its star stays, as a favorite without a file.
      assert.deepEqual(selectFavoriteTrackIds(db), []);
      assert.deepEqual(
        selectFavoritesWithoutFile(db).map((favorite) => favorite.song),
        [{ source: "unsearched", song: luckyEntry }],
      );
    } finally {
      closeTestDatabase(db);
    }
  });

  test("a song downloaded from YouTube Music becomes a YT Music entry of its video", async () => {
    const db = await openTestDatabase();
    try {
      const lucky = addTrack(db, { ...LUCKY, explicit: "explicit" });
      db.run(sql`UPDATE tracks SET video_id = 'lucky-video' WHERE id = ${lucky}`);
      const night = createPlaylist(db, "Night", [{ source: "library", trackId: lucky }], 100);

      removeSongs(db, creditSplits(), [lucky], 1_000);

      assert.deepEqual(entriesOf(db, night.playlistId), [
        {
          source: "stream",
          song: { ...luckyEntry, videoId: "lucky-video", albumId: null, explicit: true },
          addedAt: 100,
        },
      ]);
    } finally {
      closeTestDatabase(db);
    }
  });
});

describe("a music video leaving the Library", () => {
  test("keeps its kind in its entries, so they still swap for the original", async () => {
    const db = await openTestDatabase();
    try {
      const lucky = addTrack(db, LUCKY);
      db.run(
        sql`UPDATE tracks SET video_id = 'lucky-video', video_type = 'omv' WHERE id = ${lucky}`,
      );
      const night = createPlaylist(db, "Night", [{ source: "library", trackId: lucky }], 100);

      removeSongs(db, creditSplits(), [lucky], 1_000);

      const [entry] = entriesOf(db, night.playlistId);
      assert.equal(entry?.source, "stream");
      assert.equal(
        entry !== undefined && "videoType" in entry.song ? entry.song.videoType : null,
        "MUSIC_VIDEO_TYPE_OMV",
      );
    } finally {
      closeTestDatabase(db);
    }
  });
});

describe("every way a song leaves the Library keeps its entries", () => {
  const pathOf = (db: TestDatabase, id: number): string =>
    db.get<{ path: string }>(sql`SELECT path FROM tracks WHERE id = ${id}`)?.path ?? "";

  test("a signed-out scan that no longer finds the file", async () => {
    const db = await openTestDatabase();
    try {
      const lucky = addTrack(db, LUCKY);
      const night = createPlaylist(db, "Night", [{ source: "library", trackId: lucky }], 100);

      filesGone(db, creditSplits(), [pathOf(db, lucky)], 1_000);

      assert.deepEqual(entriesOf(db, night.playlistId), [
        { source: "unsearched", song: luckyEntry, addedAt: 100 },
      ]);
    } finally {
      closeTestDatabase(db);
    }
  });

  test("several songs deleted together, removed entries and the Graveyard's among them", async () => {
    const db = await openTestDatabase();
    try {
      const lucky = addTrack(db, LUCKY);
      const airbag = addTrack(db, AIRBAG);
      const night = createPlaylist(
        db,
        "Night",
        [
          { source: "library", trackId: lucky },
          { source: "library", trackId: airbag },
        ],
        100,
      ).playlistId;
      const [removed] = selectPlaylistEntries(db, night);
      removePlaylistItems(db, night, [removed?.itemId ?? -1], 200);

      removeSongs(db, creditSplits(), [lucky, airbag], 1_000);

      assert.deepEqual(entriesOf(db, night), [
        {
          source: "unsearched",
          song: { ...luckyEntry, title: "Airbag", durationMs: 284_000 },
          addedAt: 100,
        },
      ]);
      assert.deepEqual(
        selectPlaylistGraveyard(db, night).map((entry) => [
          entry.source,
          entry.source === "library" ? entry.track.title : entry.song.title,
          entry.removedAt,
        ]),
        [["unsearched", "Lucky", 200]],
      );
      // No entry points at a song the Library no longer has.
      assert.equal(
        db.get<{ n: number }>(
          sql`SELECT count(*) AS n FROM playlist_items WHERE track_id IS NOT NULL`,
        )?.n,
        0,
      );
    } finally {
      closeTestDatabase(db);
    }
  });

  test("the file back in the Library turns the entries into its song again", async () => {
    const db = await openTestDatabase();
    try {
      const lucky = addTrack(db, LUCKY);
      const night = createPlaylist(db, "Night", [{ source: "library", trackId: lucky }], 100);
      removeSongs(db, creditSplits(), [lucky], 1_000);

      addTrack(db, LUCKY);
      linkPlaylistEntries(db, 2_000);

      assert.deepEqual(entriesOf(db, night.playlistId), [
        { source: "library", title: "Lucky", addedAt: 100 },
      ]);
    } finally {
      closeTestDatabase(db);
    }
  });
});

describe("a starred song leaving the Library stays in Favorites", () => {
  const keyOf = (db: TestDatabase, id: number): string | null =>
    db.get<{ key: string | null }>(sql`SELECT recording_key AS key FROM tracks WHERE id = ${id}`)
      ?.key ?? null;
  const pathOf = (db: TestDatabase, id: number): string =>
    db.get<{ path: string }>(sql`SELECT path FROM tracks WHERE id = ${id}`)?.path ?? "";
  const kept = (db: TestDatabase) =>
    selectFavoritesWithoutFile(db).map((favorite) => ({
      id: favorite.id,
      title: favorite.song.song.title,
      addedAt: favorite.addedAt,
    }));

  test("Delete keeps the song starred, under its recording key, starred when it was; an unstarred song keeps none", async () => {
    const db = await openTestDatabase();
    try {
      const lucky = addTrack(db, LUCKY);
      const airbag = addTrack(db, AIRBAG);
      const key = keyOf(db, lucky);
      setFavorites(db, [lucky], true, 300);

      removeSongs(db, creditSplits(), [lucky, airbag], 1_000);

      assert.deepEqual(kept(db), [{ id: key, title: "Lucky", addedAt: 300 }]);
    } finally {
      closeTestDatabase(db);
    }
  });

  test("a song downloaded from YouTube Music keeps its video, so it streams from Favorites", async () => {
    const db = await openTestDatabase();
    try {
      const lucky = addTrack(db, LUCKY);
      db.run(sql`UPDATE tracks SET video_id = 'lucky-video' WHERE id = ${lucky}`);
      setFavorites(db, [lucky], true, 300);

      removeSongs(db, creditSplits(), [lucky], 1_000);

      const [favorite] = selectFavoritesWithoutFile(db);
      assert.equal(favorite?.song.source, "stream");
      assert.equal(favorite?.song.source === "stream" && favorite.song.song.videoId, "lucky-video");
    } finally {
      closeTestDatabase(db);
    }
  });

  test("a signed-out scan that no longer finds the file keeps the star the same way", async () => {
    const db = await openTestDatabase();
    try {
      const lucky = addTrack(db, LUCKY);
      const key = keyOf(db, lucky);
      setFavorites(db, [lucky], true, 300);

      filesGone(db, creditSplits(), [pathOf(db, lucky)], 1_000);

      assert.deepEqual(kept(db), [{ id: key, title: "Lucky", addedAt: 300 }]);
    } finally {
      closeTestDatabase(db);
    }
  });

  test("a signed-out scan losing more files than one statement takes keeps a star whose other copy goes too", async () => {
    const db = await openTestDatabase();
    try {
      const copy = addTrack(db, { ...LUCKY, album: "Lucky (single)" });
      const lucky = addTrack(db, LUCKY);
      const key = keyOf(db, lucky);
      db.run(sql`UPDATE tracks SET recording_key = ${key} WHERE id = ${copy}`);
      setFavorites(db, [lucky], true, 300);
      // The unstarred copy is in the first statement's paths, the starred file in the next.
      const gone = Array.from({ length: 499 }, (_, i) => `/Music/gone/${i}.mp3`);

      filesGone(db, creditSplits(), [pathOf(db, copy), ...gone, pathOf(db, lucky)], 1_000);

      assert.deepEqual(kept(db), [{ id: key, title: "Lucky", addedAt: 300 }]);
    } finally {
      closeTestDatabase(db);
    }
  });

  test("a song another Track of the Library still is keeps its star on that Track", async () => {
    const db = await openTestDatabase();
    try {
      const lucky = addTrack(db, LUCKY);
      const copy = addTrack(db, { ...LUCKY, album: "Lucky (single)" });
      db.run(sql`UPDATE tracks SET recording_key = ${keyOf(db, lucky)} WHERE id = ${copy}`);
      // A save links each file to its song: both copies are one song, starred together.
      linkSongs(db);
      setFavorites(db, [lucky], true, 300);

      removeSongs(db, creditSplits(), [lucky], 1_000);

      assert.deepEqual(kept(db), []);
      assert.deepEqual(selectFavoriteTrackIds(db), [copy]);
    } finally {
      closeTestDatabase(db);
    }
  });

  test("a song starred again after leaving once is kept again", async () => {
    const db = await openTestDatabase();
    try {
      const first = addTrack(db, LUCKY);
      setFavorites(db, [first], true, 300);
      removeSongs(db, creditSplits(), [first], 1_000);
      const second = addTrack(db, LUCKY);
      const key = keyOf(db, second);
      assert.ok(key !== null);
      // The file came back: it is the starred song, starred when it was.
      setFavorites(db, [second], true, 2_000);

      removeSongs(db, creditSplits(), [second], 3_000);

      assert.deepEqual(kept(db), [{ id: key, title: "Lucky", addedAt: 300 }]);
    } finally {
      closeTestDatabase(db);
    }
  });
});

describe("selectInPlaylists", () => {
  test("says whether any of the songs is in a playlist: a removed entry or a deleted playlist doesn't count", async () => {
    const db = await openTestDatabase();
    try {
      const lucky = addTrack(db, LUCKY);
      const airbag = addTrack(db, AIRBAG);
      assert.equal(selectInPlaylists(db, [lucky, airbag]), false);

      const night = createPlaylist(db, "Night", [{ source: "library", trackId: lucky }], 100);
      assert.equal(selectInPlaylists(db, [lucky]), true);
      assert.equal(selectInPlaylists(db, [airbag, lucky]), true);
      assert.equal(selectInPlaylists(db, [airbag]), false);

      const [entry] = selectPlaylistEntries(db, night.playlistId);
      removePlaylistItems(db, night.playlistId, [entry?.itemId ?? -1], 200);
      assert.equal(selectInPlaylists(db, [lucky]), false);

      const drive = createPlaylist(db, "Drive", [{ source: "library", trackId: airbag }], 300);
      deletePlaylist(db, drive.playlistId, 400);
      assert.equal(selectInPlaylists(db, [airbag]), false);
    } finally {
      closeTestDatabase(db);
    }
  });
});

describe("selectLeavingSong", () => {
  test("a song downloaded from YouTube Music, as it leaves the Library: each credit its own artist", async () => {
    const db = await openTestDatabase();
    try {
      const lucky = addTrack(db, {
        ...LUCKY,
        artist: "Radiohead & Friends",
        explicit: "explicit",
      });
      db.run(
        sql`UPDATE tracks SET video_id = 'lucky-video',
          artist_credits = '["Radiohead","Friends"]' WHERE id = ${lucky}`,
      );

      assert.deepEqual(selectLeavingSong(db, lucky), {
        videoId: "lucky-video",
        title: "Lucky",
        artist: "Radiohead & Friends",
        artists: ["Radiohead", "Friends"],
        album: "OK Computer",
        durationMs: 259_000,
        explicit: true,
        videoType: null,
      });
    } finally {
      closeTestDatabase(db);
    }
  });

  test("a song with one credit and no YouTube id; none for a song not in the Library", async () => {
    const db = await openTestDatabase();
    try {
      const lucky = addTrack(db, LUCKY);

      assert.deepEqual(selectLeavingSong(db, lucky), {
        videoId: null,
        title: "Lucky",
        artist: "Radiohead",
        artists: ["Radiohead"],
        album: "OK Computer",
        durationMs: 259_000,
        explicit: false,
        videoType: null,
      });
      assert.equal(selectLeavingSong(db, lucky + 1), null);
      assert.deepEqual([...selectLeavingSongs(db, [lucky, lucky + 1, lucky]).keys()], [lucky]);
    } finally {
      closeTestDatabase(db);
    }
  });
});
