/**
 * The old per-video stream counter (`streamed_songs`, from before each streamed play was
 * recorded) turned into counted plays, once, by the migration that drops it (docs/spec.md,
 * "The old counter"; #2449). Core decides the dates (`recoveredStreamDates`).
 */
import {
  readPlaylistYtSong,
  recordingKey,
  recoveredStreamDates,
  ytSongArtist,
  type YtAlbumSong,
} from "@wave/core";
import { sql, type SQL } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { linkToSong, streamCandidate } from "./songs.ts";

/**
 * The start of a recovered play's id for the account. The wire knows no `streamed-counter`
 * origin (older Waves and the service refuse one), so a recovered play goes up as a plain play
 * and the phone that pulls it tells it by this prefix.
 */
export const STREAM_IMPORT_PREFIX = "streamed-counter:";

/**
 * Adds a counted play of [song] at [startedAt] recovered from the old counter, under [syncId]
 * (a fresh one by default). One already in under that id stays as it is.
 */
export const importStream = (
  db: LibraryDatabase,
  song: YtAlbumSong,
  startedAt: number,
  syncId: string | SQL = sql`${STREAM_IMPORT_PREFIX} || lower(hex(randomblob(16)))`,
) => {
  const { videoId, title, artists, album, artworkUrl, durationMs } = song;
  const snapshot = {
    title,
    artist: ytSongArtist(song),
    album,
    artworkPath: null,
    thumbPath: null,
    artworkUrl,
  };
  const key = recordingKey({
    title,
    album,
    albumArtist: artists[0] ?? "",
    discNumber: null,
    trackNumber: null,
  });
  // The columns named, not every one the schema has: the migration that recovers the old
  // counter (0084) runs before later ones add theirs. The store links its song later.
  const [inserted] = db.all<{
    id: number;
  }>(sql`INSERT INTO play_events (video_id, streamed_song, started_at, listened_ms,
      duration_ms, snapshot, recording_key, counted, end_reason, imported_from, sync_id)
    VALUES (${videoId}, ${JSON.stringify(song)}, ${startedAt}, ${durationMs ?? 0}, ${durationMs},
      ${JSON.stringify(snapshot)}, ${key}, 1, 'completed', 'streamed-counter', ${syncId})
    ON CONFLICT DO NOTHING RETURNING id AS "id"`);
  // Its song, by Core's rules, once the store has songs (not in the migration 0084 runs).
  const songs = db.all(sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'songs'`);
  if (inserted === undefined || songs.length === 0) return;
  const { candidate, credit } = streamCandidate(song, key);
  db.run(sql`UPDATE play_events SET song_id = ${linkToSong(db, candidate, credit).songId}
    WHERE id = ${inserted.id}`);
};

/**
 * Turns the old counter into counted plays, in the migration that drops it (#2449). Only this
 * phone's plays of a video in its counter's dates are already in it: another phone's recovered
 * plays, pulled before this upgrade, are not, and get their mark here. Each recovered play's
 * id comes from its video, its counter's first date and its place, so a phone restored from a
 * backup taken before the upgrade recovers the plays the account already has.
 */
export const recoverStreams = (db: LibraryDatabase) => {
  const pulled = sql`p.sync_id LIKE ${`${STREAM_IMPORT_PREFIX}%`}`;
  const rows = db.all<{
    song: string;
    plays: number;
    firstPlayedAt: number;
    lastPlayedAt: number;
    recorded: number;
  }>(sql`
 SELECT song, plays, first_played_at AS firstPlayedAt, last_played_at AS lastPlayedAt,
 (SELECT count(*) FROM play_events p WHERE p.video_id = s.video_id AND p.counted = 1
 AND p.imported_from IS NULL AND NOT coalesce(${pulled}, 0)
 AND p.started_at BETWEEN s.first_played_at AND s.last_played_at) AS recorded
 FROM streamed_songs s`);
  db.run(sql`UPDATE play_events AS p SET imported_from = 'streamed-counter'
    WHERE p.video_id IS NOT NULL AND p.imported_from IS NULL AND ${pulled}`);
  for (const row of rows) {
    const song = readPlaylistYtSong(row.song);
    if (song === null) continue;
    recoveredStreamDates(row, row.recorded).forEach((at, i) =>
      importStream(
        db,
        song,
        at,
        `${STREAM_IMPORT_PREFIX}${song.videoId}:${row.firstPlayedAt}:${i}`,
      ),
    );
  }
};
