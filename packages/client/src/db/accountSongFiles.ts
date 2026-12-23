/**
 * The files here of account songs whose recording key no file here has (#2647): the same song
 * tagged differently on another phone (Core's `fileOfAccountSong`). Only looks them up;
 * `claimAccountSongs.ts`, `missingSongs.ts` and `syncRows.ts` act on them.
 */
import {
  fileOfAccountSong,
  songAliases,
  type AccountSong,
  type AccountSongFile,
  type FoundAccountSong,
  type SyncSongFields,
} from "@wave/core";
import { sql, type SQL } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";

/** An account song as stored (`account_songs`). */
interface AccountSongRow {
  readonly key: string;
  readonly song: string;
  readonly changedAt: number;
  readonly phoneId: string;
}

/** The columns of a live `account_songs` row `a`, as `AccountSongRow`. */
const liveSongs = sql`SELECT a.recording_key AS "key", a.song AS "song", a.changed_at AS "changedAt",
    a.phone_id AS "phoneId" FROM account_songs AS a WHERE NOT a.deleted AND a.song IS NOT NULL`;

const accountSong = ({ key, song, changedAt, phoneId }: AccountSongRow): AccountSong => {
  const { durationMs, videoId } = JSON.parse(song) as SyncSongFields;
  return { recordingKey: key, durationMs, videoId, changedAt, phoneId };
};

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
      sql`${liveSongs} AND a.recording_key IN (SELECT value FROM json_each(${JSON.stringify(some)}))`,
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

const filesOf = (db: LibraryDatabase, row: AccountSongRow): FoundAccountSong<number> | null => {
  const { key } = row;
  const song = JSON.parse(row.song) as SyncSongFields;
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
  const onAlbum = (column: SQL) =>
    sql`${column} >= ${`${album}\u001f`} AND ${column} < ${`${album}\u0020`}`;
  const files = db.all<{
    id: number;
    recordingKey: string;
    durationMs: number;
    videoId: string | null;
    ofSong: number;
    accountDeleted: number | null;
    accountChangedAt: number | null;
    accountPhoneId: string | null;
  }>(
    sql`WITH of_song AS MATERIALIZED (SELECT f.track_id AS id FROM song_aliases AS s
          JOIN song_files AS f ON f.song_id = s.song_id
          WHERE s.alias IN (${sql.join(
            aliases.map((alias) => sql`${alias}`),
            sql`, `,
          )})),
        near AS (SELECT id FROM of_song UNION SELECT id FROM tracks
          WHERE ${onAlbum(sql`recording_key`)})
      SELECT t.id AS "id", t.recording_key AS "recordingKey", t.duration_ms AS "durationMs",
        t.video_id AS "videoId", t.id IN (SELECT id FROM of_song) AS "ofSong",
        a.deleted AS "accountDeleted", a.changed_at AS "accountChangedAt",
        a.phone_id AS "accountPhoneId"
      FROM near JOIN tracks AS t ON t.id = near.id
      LEFT JOIN account_songs AS a ON a.recording_key = t.recording_key
      WHERE t.path IS NOT NULL AND t.recording_key IS NOT NULL ORDER BY t.id`,
  );
  if (files.length === 0) return null;
  // The album's songs no file here has: one of them may be the same file's as well.
  const others = db.all<AccountSongRow>(
    sql`${liveSongs} AND a.recording_key <> ${key} AND ${onAlbum(sql`a.recording_key`)}
      AND NOT EXISTS (SELECT 1 FROM tracks AS t
        WHERE t.recording_key = a.recording_key AND t.path IS NOT NULL)`,
  );
  return fileOfAccountSong(
    accountSong(row),
    files.map(
      ({
        ofSong,
        accountDeleted,
        accountChangedAt,
        accountPhoneId,
        ...file
      }): AccountSongFile<number> => ({
        ...file,
        sameSong: ofSong !== 0,
        account:
          accountChangedAt === null || accountPhoneId === null
            ? null
            : {
                deleted: accountDeleted !== 0,
                changedAt: accountChangedAt,
                phoneId: accountPhoneId,
              },
      }),
    ),
    others.map(accountSong),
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
