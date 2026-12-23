/**
 * The files here of account songs whose recording key no file here has (#2647): the same song
 * tagged differently on another phone (Core's `fileOfAccountSong`). Only looks them up;
 * `missingSongs.ts` and `syncRows.ts` act on them.
 */
import {
  fileOfAccountSong,
  songAliases,
  type AccountSongFile,
  type FoundAccountSong,
  type SyncSongFields,
} from "@wave/core";
import { sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";

/** The account's live song [key] (`account_songs`). */
interface AccountSongRow {
  readonly key: string;
  readonly song: string;
  readonly changedAt: number;
  readonly phoneId: string;
}

/** The songs among [keys] that are files here, and which: those not live, or no file's, are left out. */
export const selectAccountSongFiles = (
  db: LibraryDatabase,
  keys: readonly string[],
): Map<string, FoundAccountSong<number>> => {
  const found = new Map<string, FoundAccountSong<number>>();
  // A new phone has no file to look among.
  if (keys.length === 0 || !hasFiles(db)) return found;
  for (const some of chunks([...new Set(keys)])) {
    const rows = db.all<AccountSongRow>(
      sql`SELECT recording_key AS "key", song AS "song", changed_at AS "changedAt",
          phone_id AS "phoneId" FROM account_songs
        WHERE NOT deleted AND song IS NOT NULL
          AND recording_key IN (SELECT value FROM json_each(${JSON.stringify(some)}))`,
    );
    for (const row of rows) {
      const files = filesOf(db, row);
      if (files !== null) found.set(row.key, files);
    }
  }
  return found;
};

const hasFiles = (db: LibraryDatabase): boolean =>
  db.all(sql`SELECT 1 FROM tracks WHERE path IS NOT NULL LIMIT 1`).length > 0;

const filesOf = (
  db: LibraryDatabase,
  { key, song: stored, changedAt, phoneId }: AccountSongRow,
): FoundAccountSong<number> | null => {
  const song = JSON.parse(stored) as SyncSongFields;
  const aliases = songAliases({
    videoIds: song.videoId === null ? [] : [song.videoId],
    recordingKey: key,
    title: song.title,
    artist: song.credit,
    album: song.album,
    albumArtist: song.albumArtist,
    durationMs: song.durationMs,
  });
  // The album's files, by the start their keys share (a range of the key's index), and the song's.
  const album = key.split("\u001f").slice(0, 2).join("\u001f");
  const files = db.all<{
    id: number;
    recordingKey: string;
    durationMs: number;
    ofSong: number;
    removedAt: number | null;
    removedBy: string | null;
  }>(
    sql`WITH of_song AS MATERIALIZED (SELECT f.track_id AS id FROM song_aliases AS s
          JOIN song_files AS f ON f.song_id = s.song_id
          WHERE s.alias IN (${sql.join(
            aliases.map((alias) => sql`${alias}`),
            sql`, `,
          )})),
        near AS (SELECT id FROM of_song UNION SELECT id FROM tracks
          WHERE recording_key >= ${`${album}\u001f`} AND recording_key < ${`${album}\u0020`})
      SELECT t.id AS "id", t.recording_key AS "recordingKey", t.duration_ms AS "durationMs",
        t.id IN (SELECT id FROM of_song) AS "ofSong", a.changed_at AS "removedAt",
        a.phone_id AS "removedBy"
      FROM near JOIN tracks AS t ON t.id = near.id
      LEFT JOIN account_songs AS a ON a.recording_key = t.recording_key AND a.deleted
      WHERE t.path IS NOT NULL AND t.recording_key IS NOT NULL ORDER BY t.id`,
  );
  return fileOfAccountSong(
    { recordingKey: key, durationMs: song.durationMs, changedAt, phoneId },
    files.map(({ removedAt, removedBy, ofSong, ...file }): AccountSongFile<number> => ({
      ...file,
      sameSong: ofSong !== 0,
      removed:
        removedAt === null || removedBy === null
          ? null
          : { changedAt: removedAt, phoneId: removedBy },
    })),
  );
};

/**
 * Those of [keys], which no Track has, that are a file's song here while the account has both
 * its key and the file's own: rows naming the key are the file's. A song whose file is about to
 * take the key isn't here (`claimAccountSongsSteps` gives it, and its rows wait until then).
 */
export const selectSharedSongFiles = (
  db: LibraryDatabase,
  keys: readonly string[],
): Map<string, number> =>
  new Map(
    [...selectAccountSongFiles(db, keys)].flatMap(([key, { ids, takesKey }]) => {
      const [id] = ids;
      return takesKey || id === undefined ? [] : [[key, id] as const];
    }),
  );
