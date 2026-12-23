/**
 * Snapshot songs (#2472): a song with no Library file and no known video still ranks, with
 * the credit and cover it keeps, and once a search finds its video it plays that.
 */
import {
  rankSongPlays,
  snapshotSongRef,
  snapshotSongVideoId,
  type PlayEvent,
  type YtAlbumSong,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { eq, sql } from "drizzle-orm";
import assert from "node:assert/strict";
import { test } from "node:test";

import { creditSplits, relinkCredits } from "./credits.ts";
import { homeSections, recordPlay } from "./playHistory.ts";
import { removeTracks } from "./save.ts";
import * as schema from "./schema.ts";
import { linkFileSongs, linkSongVideo } from "./songs.ts";
import { songPlayTotals } from "./stats.ts";
import { rankSongs, statsDatabaseReads } from "./statsQueries.ts";
import { streamedSongsOf } from "./streamedSongs.ts";
import { addTrack, openTestDatabase, type TestDatabase } from "./testDatabase.ts";

const play = (trackId: number | string, startedAt: number): PlayEvent => ({
  trackId: String(trackId),
  context: null,
  startedAt,
  listenedMs: 180_000,
  durationMs: 180_000,
  endReason: "completed",
  counted: true,
  source: "phone",
});

const allTime = { from: null, to: 100_000 };

const addSong = (db: TestDatabase, title: string, artworkHash?: string): number => {
  const id = addTrack(db, {
    title,
    artist: "Paper Kites",
    album: "Paper Moon",
    durationMs: 181_000,
    artworkHash,
  });
  relinkCredits(db, creditSplits());
  linkFileSongs(db, [id]);
  return id;
};

const songOf = (db: TestDatabase, trackId: number): number =>
  db.get<{ id: number }>(sql`SELECT song_id AS "id" FROM song_files WHERE track_id = ${trackId}`)!
    .id;

const deleteSongs = (db: TestDatabase, ...ids: number[]): void =>
  removeTracks(
    db,
    creditSplits(),
    ids.map(
      (id) => db.select().from(schema.tracks).where(eq(schema.tracks.id, id)).get()?.path ?? "",
    ),
  );

const stream = (videoId: string, title: string): YtAlbumSong => ({
  videoId,
  title,
  artists: ["Paper Kites"],
  album: "Paper Moon",
  artworkUrl: null,
  durationMs: 181_000,
  explicit: false,
  albumId: null,
});

const playsBySong = (db: TestDatabase) =>
  Object.fromEntries(
    db
      .all<{ song: number | null; plays: number }>(
        sql`SELECT song_id AS "song", count(*) AS "plays" FROM play_events GROUP BY song_id`,
      )
      .map((row) => [String(row.song), row.plays]),
  );

/** Stats' song ranking as its rows show it: each song's video id, title and plays. */
const statsSongs = async (db: TestDatabase) =>
  (
    await Effect.runPromise(
      rankSongs(statsDatabaseReads(db), rankSongPlays(songPlayTotals(db, allTime), 10)),
    )
  ).map(({ item, countedPlays }) =>
    item.source === "library"
      ? [item.track.id, item.track.title, countedPlays]
      : [item.song.videoId, item.song.title, countedPlays],
  );

/** Home's Most played as its rows show it. */
const homeSongs = (db: TestDatabase) =>
  homeSections(db).mostPlayed.map((row) =>
    row.source === "library"
      ? [row.track.id, row.track.title, row.playCount]
      : [row.song.videoId, row.song.title, row.playCount],
  );

/** A song deleted with its file, whose plays have no video: a snapshot song. */
const deletedSong = async () => {
  const db = await openTestDatabase();
  const gone = addSong(db, "Low Tide", "c0ffee");
  for (const at of [1_000, 2_000, 3_000]) recordPlay(db, play(gone, at));
  const kept = addSong(db, "Night Bus");
  recordPlay(db, play(kept, 4_000));
  const song = songOf(db, gone);
  deleteSongs(db, gone);
  return { db, song, kept };
};

test("a song with no file and no video ranks by its song, with its title, artist and cover", async () => {
  const { db, song, kept } = await deletedSong();

  assert.deepEqual(
    songPlayTotals(db, allTime)
      .filter((row) => row.song.kind === "library" && row.song.id < 0)
      .map((row) => [row.song, row.countedPlays]),
    [[snapshotSongRef(song), 3]],
  );
  const shown = [
    [snapshotSongVideoId(song), "Low Tide", 3],
    [kept, "Night Bus", 1],
  ];
  assert.deepEqual(await statsSongs(db), shown);
  assert.deepEqual(homeSongs(db), shown);
  assert.equal(homeSections(db, "files").mostPlayed.length, 1);
  const row = streamedSongsOf(db, [snapshotSongVideoId(song)]).get(snapshotSongVideoId(song));
  assert.deepEqual(row && { artists: row.artists, album: row.album, artworkUrl: row.artworkUrl }, {
    artists: ["Paper Kites"],
    album: "Paper Moon",
    artworkUrl: "file:///covers/c0ffee.thumb.jpg",
  });
});

test("a found video is stored on the song: it ranks by it and its stream's plays join it", async () => {
  const { db, song, kept } = await deletedSong();

  assert.equal(linkSongVideo(db, song, "vid-low"), song);
  // The next tap plays the video with no search.
  const shown = [
    ["vid-low", "Low Tide", 3],
    [kept, "Night Bus", 1],
  ];
  assert.deepEqual(await statsSongs(db), shown);
  assert.deepEqual(homeSongs(db), shown);

  // YouTube Music's title for the recording differs: the video finds the song all the same.
  recordPlay(db, play("yt:vid-low", 5_000), false, stream("vid-low", "Low Tide (Remastered)"));
  assert.deepEqual(playsBySong(db), { [song]: 4, [songOf(db, kept)]: 1 });
  assert.equal(linkSongVideo(db, song, "vid-low"), song);
});

test("a found video another song already has merges the two, their plays adding up", async () => {
  const { db, song } = await deletedSong();
  recordPlay(db, play("yt:vid-tide", 6_000), false, stream("vid-tide", "Tide (Live Session)"));
  const streamed = db.get<{ id: number }>(
    sql`SELECT song_id AS "id" FROM play_events WHERE video_id = 'vid-tide'`,
  )!.id;
  assert.notEqual(streamed, song);

  const survivor = linkSongVideo(db, song, "vid-tide");

  assert.equal(survivor, Math.min(song, streamed));
  assert.equal(playsBySong(db)[String(survivor)], 4);
  assert.equal(db.all(sql`SELECT 1 FROM songs WHERE id = ${Math.max(song, streamed)}`).length, 0);
});
