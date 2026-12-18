import {
  readPlaylistYtSong,
  recordingKey,
  recoveredStreamDates,
  ytSongArtist,
  type YtAlbumSong,
} from "@wave/core";
import { sql } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { playEvents } from "./schema.ts";

/** These local counts predate event ids. Different devices have independent counters.
 * A prefix carries the import marker through the existing sync protocol. */
export const STREAM_IMPORT_PREFIX = "streamed-counter:";

export const importStream = (db: LibraryDatabase, song: YtAlbumSong, startedAt: number) => {
  const { videoId, title, artists, album, artworkUrl, durationMs } = song;
  db.insert(playEvents)
    .values({
      videoId,
      streamedSong: song,
      startedAt,
      listenedMs: durationMs ?? 0,
      durationMs,
      snapshot: {
        title,
        artist: ytSongArtist(song),
        album,
        artworkPath: null,
        thumbPath: null,
        artworkUrl,
      },
      recordingKey: recordingKey({
        title,
        album,
        albumArtist: artists[0] ?? "",
        discNumber: null,
        trackNumber: null,
      }),
      counted: true,
      endReason: "completed",
      importedFrom: "streamed-counter",
      syncId: sql`${STREAM_IMPORT_PREFIX} || lower(hex(randomblob(16)))`,
    })
    .run();
};

/** Run in the migration transaction before dropping the old counter. */
export const recoverStreams = (db: LibraryDatabase) => {
  const rows = db.all<{
    song: string;
    plays: number;
    firstPlayedAt: number;
    lastPlayedAt: number;
    recorded: number;
  }>(sql`
 SELECT song, plays, first_played_at AS firstPlayedAt, last_played_at AS lastPlayedAt,
 (SELECT count(*) FROM play_events p WHERE p.video_id = s.video_id AND p.counted = 1
 AND p.started_at BETWEEN s.first_played_at AND s.last_played_at) AS recorded
 FROM streamed_songs s`);
  for (const row of rows) {
    const song = readPlaylistYtSong(row.song);
    if (song === null) continue;
    for (const at of recoveredStreamDates(row, row.recorded)) importStream(db, song, at);
  }
};
