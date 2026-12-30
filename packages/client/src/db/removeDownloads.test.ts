/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  downloadsRemoval,
  markVideoGone,
  writePlaylistYtSong,
  type PlaylistSong,
  type YtAlbumSong,
} from "@wave/core";
import { eq, sql } from "drizzle-orm";

import { creditSplits } from "./credits.ts";
import { removeSongs } from "./missingSongs.ts";
import { recordPlay, selectFavoriteTrackIds } from "./playHistory.ts";
import {
  appendPlaylistSongs,
  createPlaylist,
  deletePlaylist,
  removePlaylistItems,
  selectPlaylistEntries,
  selectPlaylistMenuFacts,
  selectPlaylistsMenuFacts,
} from "./playlists.ts";
import {
  albumAllDownloaded,
  playlistAllDownloaded,
  selectListDownloads,
  type DownloadsOf,
} from "./removeDownloads.ts";
import * as schema from "./schema.ts";
import { linkSongs } from "./songs.ts";
import { selectFavoritesWithoutFile } from "./favoritesWithoutFile.ts";
import {
  addMissingSong,
  addTrack,
  closeTestDatabase,
  openTestDatabase,
  star,
  type FixtureTrack,
  type TestDatabase,
} from "./testDatabase.ts";

const withDatabase = async (run: (db: TestDatabase) => void): Promise<void> => {
  const db = await openTestDatabase();
  try {
    run(db);
  } finally {
    closeTestDatabase(db);
  }
};

/** A song downloaded from YouTube Music, linked to its song as a save links it. */
const addDownload = (db: TestDatabase, track: FixtureTrack, videoId = `v-${track.title}`) => {
  const id = addTrack(db, track);
  db.update(schema.tracks).set({ videoId }).where(eq(schema.tracks.id, id)).run();
  linkSongs(db);
  return id;
};

const file = (trackId: number): PlaylistSong => ({ source: "library", trackId });
const ytSong = (title: string, videoId = `v-${title}`): YtAlbumSong => ({
  videoId,
  title,
  artists: ["Artist"],
  album: null,
  albumId: null,
  durationMs: 180_000,
  artworkUrl: null,
  explicit: false,
});
const playlist = (db: TestDatabase, name: string, songs: readonly PlaylistSong[]): number =>
  createPlaylist(db, name, songs, 100).playlistId;

const goes = (db: TestDatabase, list: DownloadsOf): string[] =>
  downloadsRemoval(selectListDownloads(db, list))
    .goes.map((song) => song.title)
    .sort();
const factsOf = (db: TestDatabase, list: DownloadsOf, title: string) => {
  const found = selectListDownloads(db, list).find((song) => song.title === title);
  assert.ok(found !== undefined);
  const { inAnotherPlaylist, starred, onYouTubeMusic } = found;
  return { inAnotherPlaylist, starred, onYouTubeMusic };
};
const FREE = { inAnotherPlaylist: false, starred: false, onYouTubeMusic: true };

describe("a list's downloads", () => {
  test("a playlist's own downloads go, each with its file and size", () =>
    withDatabase((db) => {
      const a = addDownload(db, { title: "A" });
      const list = { kind: "playlist", id: playlist(db, "Mine", [file(a)]) } as const;
      assert.equal(playlistAllDownloaded(db, list.id), true);
      assert.deepEqual(selectListDownloads(db, list), [
        {
          id: a,
          path: "/Music/A (single)/A.mp3",
          title: "A",
          sizeBytes: 1_000,
          videoId: "v-A",
          ...FREE,
        },
      ]);
    }));

  test("a live entry of another live playlist keeps a song; a removed one or a deleted playlist's doesn't", () =>
    withDatabase((db) => {
      const [a, b, c] = ["A", "B", "C"].map((title) => addDownload(db, { title }));
      const list = {
        kind: "playlist",
        id: playlist(db, "Mine", [file(a!), file(b!), file(c!)]),
      } as const;
      playlist(db, "Other", [file(a!)]);
      const removed = playlist(db, "Removed", [file(b!)]);
      removePlaylistItems(db, removed, [selectPlaylistEntries(db, removed)[0]!.itemId], 200);
      deletePlaylist(db, playlist(db, "Deleted", [file(c!)]), 200);
      assert.deepEqual(factsOf(db, list, "A"), { ...FREE, inAnotherPlaylist: true });
      assert.deepEqual(goes(db, list), ["B", "C"]);
    }));

  test("another playlist's stream of the song, or another copy of it, keeps it too", () =>
    withDatabase((db) => {
      const a = addDownload(db, { title: "A" });
      const b = addDownload(db, { title: "B" });
      const list = { kind: "playlist", id: playlist(db, "Mine", [file(a), file(b)]) } as const;
      const other = playlist(db, "Other", [
        { source: "stream", song: ytSong("A") },
        file(addTrack(db, { title: "Filler" })),
      ]);
      // The other playlist's second entry plays another file of B's song.
      const copy = addTrack(db, { title: "B", album: "Best Of" });
      const songOf = (track: number) =>
        db.get<{ id: number }>(
          sql`SELECT song_id AS "id" FROM song_files WHERE track_id = ${track}`,
        )!.id;
      db.run(
        sql`INSERT OR REPLACE INTO song_files (track_id, song_id) VALUES (${copy}, ${songOf(b)})`,
      );
      const second = selectPlaylistEntries(db, other)[1]!.itemId;
      db.run(sql`UPDATE playlist_items SET track_id = ${copy}, song_id = ${songOf(b)}
        WHERE id = ${second}`);
      assert.deepEqual(goes(db, list), []);
      assert.equal(factsOf(db, list, "A").inAnotherPlaylist, true);
      assert.equal(factsOf(db, list, "B").inAnotherPlaylist, true);
    }));

  test("an unsearched entry elsewhere keeps the songs of its title, linked to a song or not", () =>
    withDatabase((db) => {
      const a = addDownload(db, { title: "A" });
      const list = { kind: "playlist", id: playlist(db, "Mine", [file(a)]) } as const;
      db.update(schema.tracks).set({ matchTitle: "a" }).run();
      const other = playlist(db, "Pulled", [
        {
          source: "unsearched",
          song: {
            title: "A",
            artists: ["Artist"],
            album: null,
            durationMs: null,
            artworkUrl: null,
          },
        },
      ]);
      db.run(sql`UPDATE playlist_items SET song_id = NULL, match_title = 'a'
        WHERE playlist_id = ${other}`);
      assert.equal(factsOf(db, list, "A").inAnotherPlaylist, true);
      // Linked to a song of its own, it still isn't known which recording it will find.
      db.run(
        sql`INSERT INTO songs (credit_source, title, artist) VALUES ('stream', 'A', 'Artist')`,
      );
      db.run(sql`UPDATE playlist_items SET song_id = (SELECT max(id) FROM songs)
        WHERE playlist_id = ${other}`);
      assert.equal(factsOf(db, list, "A").inAnotherPlaylist, true);
      // A stream linked to another song is known to be that one.
      const stream = writePlaylistYtSong(ytSong("A", "v-cover"));
      db.run(sql`UPDATE playlist_items SET yt_song = ${stream} WHERE playlist_id = ${other}`);
      assert.equal(factsOf(db, list, "A").inAnotherPlaylist, false);
    }));

  test("a star keeps a song, and an unstarred one goes", () =>
    withDatabase((db) => {
      const a = addDownload(db, { title: "A" });
      const b = addDownload(db, { title: "B" });
      star(db, a, 100);
      star(db, b, 100);
      db.run(sql`UPDATE song_stars SET deleted = 1
        WHERE song_id = (SELECT song_id FROM song_files WHERE track_id = ${b})`);
      const list = { kind: "playlist", id: playlist(db, "Mine", [file(a), file(b)]) } as const;
      assert.deepEqual(factsOf(db, list, "A"), { ...FREE, starred: true });
      assert.deepEqual(goes(db, list), ["B"]);
    }));

  test("the owner's own file stays unless its song has a known video", () =>
    withDatabase((db) => {
      const mine = addTrack(db, { title: "Mine" });
      const matched = addTrack(db, { title: "Matched" });
      linkSongs(db);
      db.run(sql`INSERT INTO song_aliases (alias, song_id)
        SELECT 'v:found', song_id FROM song_files WHERE track_id = ${matched}`);
      const list = {
        kind: "playlist",
        id: playlist(db, "Mine", [file(mine), file(matched)]),
      } as const;
      assert.deepEqual(factsOf(db, list, "Mine"), { ...FREE, onYouTubeMusic: false });
      assert.deepEqual(goes(db, list), ["Matched"]);
    }));

  test("a song whose video YouTube said is gone stays: its file is the only copy", () =>
    withDatabase((db) => {
      const a = addDownload(db, { title: "A" });
      const list = { kind: "playlist", id: playlist(db, "Mine", [file(a)]) } as const;
      const gone = playlist(db, "Gone", [{ source: "stream", song: ytSong("Else", "v-else") }]);
      const marked = markVideoGone(writePlaylistYtSong(ytSong("A")), 100);
      db.run(sql`UPDATE playlist_items SET yt_song = ${marked}, deleted = 1
        WHERE playlist_id = ${gone}`);
      assert.deepEqual(factsOf(db, list, "A"), { ...FREE, onYouTubeMusic: false });
    }));

  test("a file no song is linked to says nothing for sure, so it stays", () =>
    withDatabase((db) => {
      const a = addDownload(db, { title: "A" });
      const list = { kind: "playlist", id: playlist(db, "Mine", [file(a)]) } as const;
      db.run(sql`DELETE FROM song_files WHERE track_id = ${a}`);
      assert.deepEqual(factsOf(db, list, "A"), {
        inAnotherPlaylist: null,
        starred: null,
        onYouTubeMusic: true,
      });
      assert.deepEqual(goes(db, list), []);
    }));

  test("every playlist keeps an album's song", () =>
    withDatabase((db) => {
      const a = addDownload(db, { title: "A", album: "Record" });
      addDownload(db, { title: "B", album: "Record" });
      playlist(db, "Mine", [file(a)]);
      const albumId = db.get<{ id: number }>(
        sql`SELECT album_id AS "id" FROM tracks WHERE id = ${a}`,
      )!.id;
      assert.deepEqual(goes(db, { kind: "album", id: albumId }), ["B"]);
      assert.equal(albumAllDownloaded(db, albumId), true);
      addMissingSong(db, { title: "C", album: "Record" });
      assert.equal(albumAllDownloaded(db, albumId), false);
    }));

  test("a streamed list's songs are judged by every playlist; one gone from the Library isn't listed", () =>
    withDatabase((db) => {
      const a = addDownload(db, { title: "A" });
      const b = addDownload(db, { title: "B" });
      playlist(db, "Mine", [file(a)]);
      assert.deepEqual(goes(db, { kind: "tracks", trackIds: [a, b, b, 999] }), ["B"]);
    }));

  test("a deleted playlist has no downloads to remove", () =>
    withDatabase((db) => {
      const id = playlist(db, "Mine", [file(addDownload(db, { title: "A" }))]);
      deletePlaylist(db, id, 200);
      assert.deepEqual(selectListDownloads(db, { kind: "playlist", id }), []);
    }));
});

test("a playlist's menu offers Remove Downloads once every entry is a file and one was downloaded", () =>
  withDatabase((db) => {
    const a = addDownload(db, { title: "A" });
    const mine = addTrack(db, { title: "Mine" });
    linkSongs(db);
    const whole = playlist(db, "Whole", [file(a), file(mine)]);
    const own = playlist(db, "Own", [file(mine)]);
    const empty = playlist(db, "Empty", []);
    const partly = playlist(db, "Partly", [file(a), { source: "stream", song: ytSong("B") }]);
    const missing = playlist(db, "Missing", [file(a), file(addMissingSong(db, { title: "C" }))]);
    const all = selectPlaylistsMenuFacts(db);
    for (const [id, allDownloaded] of [
      [whole, true],
      [own, false],
      [empty, false],
      [partly, false],
      [missing, false],
    ] as const) {
      assert.equal(selectPlaylistMenuFacts(db, id).allDownloaded, allDownloaded, String(id));
      assert.equal(all.get(id)?.allDownloaded ?? false, allDownloaded, String(id));
    }
  }));

test("a removed download keeps its playlist entry in place, its plays and its star, and streams", () =>
  withDatabase((db) => {
    const a = addDownload(db, { title: "A" });
    const b = addDownload(db, { title: "B" });
    const id = playlist(db, "Mine", [file(a), file(b)]);
    recordPlay(db, {
      trackId: String(a),
      context: null,
      startedAt: 1_000,
      listenedMs: 180_000,
      durationMs: 180_000,
      endReason: "completed",
      counted: true,
      source: "phone",
    });
    // Starred between the decision and the delete, a star still outlives the file.
    star(db, a, 100);
    const before = selectPlaylistEntries(db, id).map((entry) => entry.addedAt);
    const plays = () =>
      db.all<{ songId: number }>(sql`SELECT song_id AS "songId" FROM play_events`);
    const played = plays();
    assert.equal(played.length, 1);

    removeSongs(db, creditSplits(), [a], 500);

    const entries = selectPlaylistEntries(db, id);
    assert.deepEqual(
      entries.map((entry) => entry.source),
      ["stream", "library"],
    );
    assert.equal(entries[0]!.source === "stream" && entries[0]!.song.videoId, "v-A");
    assert.deepEqual(
      entries.map((entry) => entry.addedAt),
      before,
    );
    assert.deepEqual(plays(), played);
    assert.deepEqual(selectFavoriteTrackIds(db), []);
    assert.equal(selectFavoritesWithoutFile(db).length, 1);
    // It offers its download again, and the rest of the playlist nothing changed.
    assert.equal(selectPlaylistMenuFacts(db, id).downloadable, true);
    appendPlaylistSongs(db, id, [file(b)], 600);
  }));

test("a numeric video id in an old playlist still protects the matching download", () =>
  withDatabase((db) => {
    const trackId = addDownload(db, { title: "Protected" }, "123");
    const id = playlist(db, "Downloads", [file(trackId)]);
    const other = playlist(db, "Old", [{ source: "stream", song: ytSong("Other") }]);
    db.run(sql`UPDATE playlist_items SET yt_song = '{"videoId":123}', song_id = NULL
      WHERE playlist_id = ${other}`);
    assert.equal(factsOf(db, { kind: "playlist", id }, "Protected").inAnotherPlaylist, true);
  }));
