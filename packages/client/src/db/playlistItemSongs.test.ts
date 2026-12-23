/**
 * Playlist items point at songs (#2475): an item keeps its song and place through its song's
 * file leaving and coming back, a stream-only item has a song, two songs in one playlist merge
 * with their items in place, a search stores its video on the song, and the Wave account still
 * gets each entry by recording key and video id.
 */
import {
  EMPTY_SYNC_TABLES,
  finishSteps,
  readPullPage,
  type PlaylistSong,
  type UnsearchedSong,
  type YtAlbumSong,
} from "@wave/core";
import { asc, eq, sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { test } from "node:test";

import { creditSplits, relinkCredits } from "./credits.ts";
import { removeSongs } from "./missingSongs.ts";
import { linkPlaylistItemSongs, linkPlaylistItemSongsSteps } from "./playlistItemSongs.ts";
import {
  appendPlaylistSongs,
  createPlaylist,
  selectPlaylistEntries,
  settleUnsearchedEntries,
} from "./playlists.ts";
import * as schema from "./schema.ts";
import { linkFileSongs } from "./songs.ts";
import { keyRecordings } from "./sync.ts";
import { applyPulledPage, selectUnpushed } from "./syncRows.ts";
import {
  addTrack,
  closeTestDatabase,
  migrateTestDatabase,
  openTestDatabase,
  type TestDatabase,
} from "./testDatabase.ts";

const NOW = 1_800_000_000_000;

const yt = (videoId: string, title: string, fields: Partial<YtAlbumSong> = {}): YtAlbumSong => ({
  videoId,
  title,
  artists: ["Paper Kites"],
  album: "Paper Moon",
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
  ...fields,
});

/** Adds a downloaded song (from [videoId], when given) and links it, as a download's save does. */
const addSong = (db: TestDatabase, title: string, videoId: string | null = null): number => {
  const id = addTrack(db, {
    title,
    artist: "Paper Kites",
    album: "Paper Moon",
    durationMs: 200_000,
  });
  if (videoId !== null)
    db.update(schema.tracks).set({ videoId }).where(eq(schema.tracks.id, id)).run();
  relinkCredits(db, creditSplits());
  keyRecordings(db);
  linkFileSongs(db, [id]);
  return id;
};

const library = (trackId: number): PlaylistSong => ({ source: "library", trackId });
const stream = (song: YtAlbumSong): PlaylistSong => ({ source: "stream", song });

/** A playlist's live items in order: what each plays and its song. */
const items = (db: TestDatabase, playlistId: number) =>
  db
    .select({
      syncId: schema.playlistItems.syncId,
      orderKey: schema.playlistItems.orderKey,
      trackId: schema.playlistItems.trackId,
      video: sql<string | null>`json_extract(${schema.playlistItems.ytSong}, '$.videoId')`,
      songId: schema.playlistItems.songId,
    })
    .from(schema.playlistItems)
    .where(
      sql`${schema.playlistItems.playlistId} = ${playlistId} AND ${schema.playlistItems.deleted} = 0`,
    )
    .orderBy(asc(schema.playlistItems.orderKey), asc(schema.playlistItems.syncId))
    .all();

const sources = (db: TestDatabase, playlistId: number) =>
  selectPlaylistEntries(db, playlistId).map((entry) =>
    entry.source === "library"
      ? `file:${entry.track.title}`
      : `${entry.source}:${entry.song.title}`,
  );

const songOfFile = (db: TestDatabase, trackId: number): number =>
  db.get<{ id: number }>(sql`SELECT song_id AS "id" FROM song_files WHERE track_id = ${trackId}`)!
    .id;

const aliasesOf = (db: TestDatabase, songId: number): string[] =>
  db
    .all<{ alias: string }>(
      sql`SELECT alias AS "alias" FROM song_aliases WHERE song_id = ${songId} ORDER BY alias`,
    )
    .map((row) => row.alias);

const deleteSong = (db: TestDatabase, trackId: number): void =>
  removeSongs(db, creditSplits(), [trackId], NOW);

test("an item survives deleting and downloading its song again, streaming it meanwhile", async () => {
  const db = await openTestDatabase();
  try {
    const first = addSong(db, "Low Tide", "vLow");
    const other = addSong(db, "Night Bus");
    const { playlistId } = createPlaylist(db, "Drive", [library(other), library(first)], NOW);
    const before = items(db, playlistId);
    const song = songOfFile(db, first);
    assert.equal(before[1]?.songId, song);

    deleteSong(db, first);
    const streaming = items(db, playlistId);
    assert.deepEqual(sources(db, playlistId), ["file:Night Bus", "stream:Low Tide"]);
    assert.deepEqual(
      streaming.map(({ syncId, orderKey, songId }) => ({ syncId, orderKey, songId })),
      before.map(({ syncId, orderKey, songId }) => ({ syncId, orderKey, songId })),
    );
    assert.equal(streaming[1]?.video, "vLow");

    const again = addSong(db, "Low Tide", "vLow");
    assert.equal(songOfFile(db, again), song);
    assert.deepEqual(sources(db, playlistId), ["file:Night Bus", "file:Low Tide"]);
    const back = items(db, playlistId);
    assert.equal(back[1]?.trackId, again);
    assert.deepEqual(
      back.map(({ syncId, orderKey, songId }) => ({ syncId, orderKey, songId })),
      before.map(({ syncId, orderKey, songId }) => ({ syncId, orderKey, songId })),
    );
  } finally {
    closeTestDatabase(db);
  }
});

test("a song with no video comes back by its recording, and a song's other file takes its items", async () => {
  const db = await openTestDatabase();
  try {
    const first = addSong(db, "Low Tide");
    const { playlistId } = createPlaylist(db, "Drive", [library(first)], NOW);
    const song = songOfFile(db, first);
    deleteSong(db, first);
    // No video: it searches, keeping its song.
    assert.deepEqual(sources(db, playlistId), ["unsearched:Low Tide"]);
    assert.equal(items(db, playlistId)[0]?.songId, song);

    const again = addSong(db, "Low Tide");
    assert.deepEqual(items(db, playlistId)[0], {
      ...items(db, playlistId)[0],
      trackId: again,
      songId: song,
    });
    // A second copy of the song: deleting one leaves its items on the other.
    db.update(schema.tracks)
      .set({ path: "/Music/Paper Moon/Low Tide (copy).mp3" })
      .where(eq(schema.tracks.id, again))
      .run();
    const copy = addTrack(db, {
      title: "Low Tide",
      artist: "Paper Kites",
      album: "Paper Moon",
      durationMs: 200_000,
    });
    relinkCredits(db, creditSplits());
    keyRecordings(db);
    linkFileSongs(db, [copy]);
    assert.equal(songOfFile(db, copy), song);
    deleteSong(db, again);
    assert.equal(items(db, playlistId)[0]?.trackId, copy);
  } finally {
    closeTestDatabase(db);
  }
});

test("a stream-only item has its song, which a download of its video then plays", async () => {
  const db = await openTestDatabase();
  try {
    const { playlistId } = createPlaylist(db, "Drive", [], NOW);
    appendPlaylistSongs(db, playlistId, [stream(yt("vOnly", "Ocean Floor"))], NOW);
    // A video no song has yet waits for the pass a start or a pull runs.
    assert.equal(items(db, playlistId)[0]?.songId, null);
    linkPlaylistItemSongs(db);
    const song = items(db, playlistId)[0]?.songId;
    assert.ok(typeof song === "number");
    assert.ok(aliasesOf(db, song).includes("v:vOnly"));
    assert.deepEqual(sources(db, playlistId), ["stream:Ocean Floor"]);
    // Another playlist adding the same video finds the song by trigger.
    const night = createPlaylist(db, "Night", [stream(yt("vOnly", "Ocean Floor"))], NOW);
    assert.equal(items(db, night.playlistId)[0]?.songId, song);

    const file = addSong(db, "Ocean Floor", "vOnly");
    assert.equal(songOfFile(db, file), song);
    assert.deepEqual(sources(db, playlistId), ["file:Ocean Floor"]);
    assert.deepEqual(sources(db, night.playlistId), ["file:Ocean Floor"]);
  } finally {
    closeTestDatabase(db);
  }
});

test("two songs in one playlist merge into its first item, in its place, playing the file", async () => {
  const db = await openTestDatabase();
  try {
    const file = addSong(db, "Low Tide");
    const before = addSong(db, "Night Bus");
    const { playlistId } = createPlaylist(
      db,
      "Drive",
      [
        library(file),
        library(before),
        // Listed under another title and album, so nothing yet says it's the same recording.
        stream(yt("vSession", "Low Tide (Paper Session)", { album: "Sessions" })),
      ],
      NOW,
    );
    linkPlaylistItemSongs(db);
    const held = items(db, playlistId);
    const fileSong = songOfFile(db, file);
    const streamSong = held[2]?.songId;
    assert.ok(typeof streamSong === "number");
    assert.notEqual(streamSong, fileSong);

    // Added after the file's item (items added at once go by their sync id).
    db.run(
      sql`UPDATE playlist_items SET added_at = added_at + 1 WHERE sync_id = ${held[2]?.syncId}`,
    );
    // A scan reads the file's source video: it's the session's recording, so the songs merge.
    db.update(schema.tracks).set({ videoId: "vSession" }).where(eq(schema.tracks.id, file)).run();
    linkFileSongs(db, [file]);

    // A playlist keeps one entry per song: the one added later goes, as a pull would remove it.
    const merged = items(db, playlistId);
    assert.deepEqual(
      merged.map(({ syncId, orderKey }) => ({ syncId, orderKey })),
      held.slice(0, 2).map(({ syncId, orderKey }) => ({ syncId, orderKey })),
    );
    assert.deepEqual(
      merged.map((item) => item.songId),
      [fileSong, songOfFile(db, before)],
    );
    assert.deepEqual(sources(db, playlistId), ["file:Low Tide", "file:Night Bus"]);
    const gone = db.get<{ removedAt: number | null; pushed: number }>(
      sql`SELECT removed_at AS "removedAt", pushed AS "pushed" FROM playlist_items
        WHERE sync_id = ${held[2]?.syncId} AND deleted = 1`,
    );
    assert.deepEqual(gone, { removedAt: null, pushed: 0 });
    assert.equal(db.all(sql`SELECT 1 FROM songs WHERE id = ${streamSong}`).length, 0);
  } finally {
    closeTestDatabase(db);
  }
});

test("a search stores the video it found on the item's song", async () => {
  const db = await openTestDatabase();
  try {
    const listed: UnsearchedSong = {
      title: "Ocean Floor",
      artists: ["Paper Kites"],
      album: "Paper Moon",
      durationMs: 200_000,
      artworkUrl: null,
    };
    const { playlistId } = createPlaylist(
      db,
      "Imported",
      [{ source: "unsearched", song: listed }],
      NOW,
    );
    linkPlaylistItemSongs(db);
    const song = items(db, playlistId)[0]?.songId;
    assert.ok(typeof song === "number");
    assert.ok(!aliasesOf(db, song).some((alias) => alias.startsWith("v:")));

    settleUnsearchedEntries(db, listed, stream(yt("vFound", "Ocean Floor")), NOW + 1);
    const settled = items(db, playlistId)[0];
    assert.equal(settled?.video, "vFound");
    assert.ok(typeof settled?.songId === "number");
    assert.ok(aliasesOf(db, settled.songId).includes("v:vFound"));
  } finally {
    closeTestDatabase(db);
  }
});

test("shared playlists still sync by recording key and video id", async () => {
  const db = await openTestDatabase();
  const remote = await openTestDatabase();
  try {
    const first = addSong(db, "Low Tide", "vLow");
    const { playlistId } = createPlaylist(
      db,
      "Drive",
      [library(first), stream(yt("vOnly", "Ocean Floor"))],
      NOW,
    );
    const key = db
      .select({ key: schema.tracks.recordingKey })
      .from(schema.tracks)
      .where(eq(schema.tracks.id, first))
      .get()?.key;
    assert.ok(typeof key === "string");
    const pushed = () =>
      selectUnpushed(db, 100, () => null).rows.playlistEntries.map((entry) =>
        "songId" in entry
          ? {
              id: entry.id,
              orderKey: entry.orderKey,
              songId: entry.songId,
              video: entry.ytSong === null ? null : JSON.parse(entry.ytSong).videoId,
            }
          : entry,
      );
    const sent = pushed();
    assert.deepEqual(
      sent.map((entry) => ("songId" in entry ? [entry.songId, entry.video] : null)),
      [
        [key, null],
        [null, "vOnly"],
      ],
    );
    assert.ok(!JSON.stringify(selectUnpushed(db, 100, () => null).rows).includes("song_id"));

    // Deleted and downloaded again, the entry goes up as the same entry of the same recording.
    deleteSong(db, first);
    addSong(db, "Low Tide", "vLow");
    assert.deepEqual(pushed()[0], sent[0]);

    // Another phone with the song places the entries on its file and stream, each with its song.
    const theirs = addSong(remote, "Low Tide", "vLow");
    const page = readPullPage(
      JSON.stringify({
        ...EMPTY_SYNC_TABLES,
        ...selectUnpushed(db, 100, () => null).rows,
        cursor: "1",
        more: false,
      }),
    );
    assert.ok(page);
    applyPulledPage(remote, page, new Map([[key, theirs]]), NOW);
    finishSteps(linkPlaylistItemSongsSteps(remote));
    const remoteId = remote.select({ id: schema.playlists.id }).from(schema.playlists).get()?.id;
    assert.ok(remoteId !== undefined);
    const placed = items(remote, remoteId);
    assert.deepEqual(
      placed.map(({ trackId, video }) => [trackId, video]),
      [
        [theirs, null],
        [null, "vOnly"],
      ],
    );
    assert.equal(placed[0]?.songId, songOfFile(remote, theirs));
    assert.ok(typeof placed[1]?.songId === "number");
    assert.ok(aliasesOf(remote, placed[1].songId).includes("v:vOnly"));
    void playlistId;
  } finally {
    closeTestDatabase(db);
    closeTestDatabase(remote);
  }
});

test("the upgrade gives every existing item its song, once", async () => {
  const db = await openTestDatabase({ through: "0086_songs" });
  try {
    const file = addSong(db, "Low Tide", "vLow");
    const { playlistId } = createPlaylist(
      db,
      "Drive",
      [library(file), stream(yt("vOnly", "Ocean Floor")), stream(yt("vLow", "Low Tide"))],
      NOW,
    );
    await migrateTestDatabase(db);
    const linked = items(db, playlistId);
    const song = songOfFile(db, file);
    assert.deepEqual(
      linked.map((item) => item.songId === song),
      [true, false, true],
    );
    assert.ok(linked.every((item) => typeof item.songId === "number"));
    const songs = db.all(sql`SELECT id FROM songs`).length;
    linkPlaylistItemSongs(db);
    assert.equal(db.all(sql`SELECT id FROM songs`).length, songs);
  } finally {
    closeTestDatabase(db);
  }
});
