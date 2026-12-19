/**
 * What a song's plays count for (#2468, #2471; docs/spec.md, Counted play): its credit is its
 * own. A song with a Library file counts for its file's artists and album; one with no file
 * left, for the artists and album it keeps (`song_artists` by artist key, `songs.album_key`),
 * while they are in the Library; a streamed song with no file, for what Core's credit resolver
 * makes of its stream (`resolvesCredits`, read by the readers that build it). Kept free of Expo
 * so the store tests run it against a real SQLite (`testDatabase.ts`).
 */
import type { SongCreditSource } from "@wave/core";
import { sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import { resolvesCredits, songFileSql, songVideoSql } from "./songs.ts";

/** A song as its credits are worked out: its file, its credit's source, and its stream's video. */
export interface SongSource {
  readonly id: number;
  readonly source: SongCreditSource;
  /** Its file (`songFileSql`), or null. */
  readonly track: number | null;
  /** The video it was last streamed as (`songVideoSql`), read only for a song with no file. */
  readonly video: string | null;
}

/**
 * The songs [ids] as their credits are worked out, in no order. Without [withVideo] (a reader
 * that leaves the songs `resolvesCredits` aside) no video is read, so no play either.
 */
export const songSources = (
  db: LibraryDatabase,
  ids: readonly number[],
  withVideo = true,
): SongSource[] =>
  chunks([...new Set(ids)]).flatMap((some) =>
    db.all<SongSource>(
      sql`WITH shown AS (
          SELECT s.id, s.credit_source, ${songFileSql(sql`s.id`)} AS track FROM songs AS s
          WHERE s.id IN (SELECT value FROM json_each(${JSON.stringify(some)})))
        SELECT id AS "id", credit_source AS "source", track AS "track",
          ${withVideo ? sql`CASE WHEN track IS NULL THEN ${songVideoSql(sql`shown.id`)} END` : sql`NULL`}
            AS "video"
        FROM shown`,
    ),
  );

/** A Library artist a song's credit names, in credit order, with the song's album. */
export interface CreditLink {
  readonly songId: number;
  readonly albumId: number | null;
  readonly artistId: number;
  readonly position: number;
  /** 1 for the first artist of the credit the Library has, else 0 (SQLite's boolean). */
  readonly primary: number;
}

/**
 * The Library artists and album each of [sources] counts for, in credit order: a song's file's
 * credit, or, with no file, the artists it keeps and the album with its `album_key`. A song that
 * `resolvesCredits` has none here.
 */
export const songCreditLinks = (
  db: LibraryDatabase,
  sources: readonly Pick<SongSource, "id" | "source" | "track">[],
): CreditLink[] => {
  const own = sources.filter((song) => !resolvesCredits(song.track, song.source));
  const files = own.flatMap((song) => (song.track === null ? [] : [[song.id, song.track]]));
  const kept = own.flatMap((song) => (song.track === null ? [song.id] : []));
  const links = [
    ...chunks(files).flatMap((some) =>
      db.all<CreditLink>(
        sql`WITH wanted (song_id, track_id) AS (
            SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]')
            FROM json_each(${JSON.stringify(some)}))
          SELECT wanted.song_id AS "songId", tracks.album_id AS "albumId",
            ta.artist_id AS "artistId", ta.position AS "position",
            ta.position = (SELECT min(position) FROM track_artists WHERE track_id = ta.track_id)
              AS "primary"
          FROM wanted JOIN track_artists AS ta ON ta.track_id = wanted.track_id
          JOIN tracks ON tracks.id = wanted.track_id`,
      ),
    ),
    ...chunks(kept).flatMap((some) =>
      db.all<CreditLink>(
        sql`SELECT c.song_id AS "songId", al.id AS "albumId", a.id AS "artistId",
            c.position AS "position",
            c.position = (SELECT min(p.position) FROM song_artists AS p
              JOIN artists AS pa ON pa.key = p.artist_key WHERE p.song_id = c.song_id) AS "primary"
          FROM song_artists AS c JOIN artists AS a ON a.key = c.artist_key
          JOIN songs AS s ON s.id = c.song_id LEFT JOIN albums AS al ON al.key = s.album_key
          WHERE c.song_id IN (SELECT value FROM json_each(${JSON.stringify(some)}))`,
      ),
    ),
  ];
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
  return links.sort((a, b) => a.songId - b.songId || a.position - b.position);
};

/**
 * The songs whose credit names any of the Library artists [artistIds] (`songCreditLinks`), each
 * with its source and the Library artists it credits, in credit order (no video: a song
 * `resolvesCredits` credits none here). Reads those artists' songs by their credit indexes,
 * never every song.
 */
export const songsCrediting = (
  db: LibraryDatabase,
  artistIds: readonly number[],
): Map<number, SongSource & { readonly artistIds: readonly number[] }> => {
  const candidates = chunks([...new Set(artistIds)]).flatMap((some) =>
    db
      .all<{ songId: number }>(
        sql`WITH wanted AS (SELECT value AS id FROM json_each(${JSON.stringify(some)}))
          SELECT f.song_id AS "songId" FROM track_artists AS ta
            JOIN song_files AS f ON f.track_id = ta.track_id
            WHERE ta.artist_id IN (SELECT id FROM wanted)
          UNION
          SELECT c.song_id FROM artists AS a JOIN song_artists AS c ON c.artist_key = a.key
            WHERE a.id IN (SELECT id FROM wanted)`,
      )
      .map((row) => row.songId),
  );
  const sources = songSources(db, candidates, false);
  const byId = new Map(sources.map((song) => [song.id, song]));
  const credited = new Map<number, number[]>();
  for (const link of songCreditLinks(db, sources)) {
    const list = credited.get(link.songId) ?? [];
    list.push(link.artistId);
    credited.set(link.songId, list);
  }
  const wanted = new Set(artistIds);
  const songs = new Map<number, SongSource & { readonly artistIds: readonly number[] }>();
  for (const [songId, ids] of credited)
    if (ids.some((id) => wanted.has(id)))
      songs.set(songId, { ...byId.get(songId)!, artistIds: ids });
  return songs;
};
