/**
 * Daily mixes page their Library and history by INTEGER PRIMARY KEY, never
 * OFFSET. Home's mix build reads each source whole, in one read off the JS
 * thread (#1348, #1351): the readers below without `Page` give the same rows
 * in the same order as every page of their page reader.
 */
import {
  readStoredGenres,
  readPlaylistEntrySong,
  readPlaylistYtSong,
  type YtAlbumSong,
} from "@wave/core";
import { sql, type SQL } from "drizzle-orm";
import { chunks } from "./chunks.ts";
import { readCredits } from "./credits.ts";
import type { LibraryDatabase } from "./database.ts";
import { decodedRows, decodedValues } from "./offThreadReads.ts";
import { readGenreHints, trackGenreHintsColumn } from "./genreClassifications.ts";
import { streamedTrack } from "./stats.ts";
import { streamedSongsOf } from "./streamedSongs.ts";
import { songRows } from "./tracks.ts";
import type { ArtistRow } from "../types.ts";

/** Rows of a page reader's page; null reads past the cursor to the end. */
type Rows = number | null;
const limited = (rows: Rows): SQL => (rows === null ? sql`` : sql`LIMIT ${rows}`);

/** A page reader's row as its reader made it, with the row's cursor. */
interface PageRow<T> {
  readonly cursor: number;
  readonly items: readonly T[];
}

/**
 * Makes [read] a page reader's row decoder. Made once per reader, so a replayed read decodes
 * its rows once, in steps, and ahead the next time it runs (`decodedRows`, #1452).
 */
const pageRows =
  <Row extends { readonly cursor: number }, T>(read: (row: Row) => readonly T[]) =>
  (row: Row): PageRow<T> => ({ cursor: row.cursor, items: read(row) });

/**
 * A page of [query]'s rows, [limit] of them, as [decode] (`pageRows`) makes them, and the
 * `cursor` of its last row to read the next page after: null for a whole read ([limit] null) or
 * past the end.
 */
const readPage = <Row extends { readonly cursor: number }, T>(
  db: LibraryDatabase,
  limit: Rows,
  query: SQL,
  decode: (row: Row) => PageRow<T>,
) => {
  const rows = decodedRows(db, sql`${query} ${limited(limit)}`, decode);
  const last = rows.at(-1);
  return {
    rows: rows.flatMap((row) => row.items),
    next: limit === null || last === undefined ? null : last.cursor,
  };
};

/** A Library song's genre hints (`trackGenreHintsColumn`), as the genre reads below select them. */
const HINTS = trackGenreHintsColumn(sql`tracks.id`);

/** Every song's multi-value genre tag and genre hints, for those with either. */
const TAGGED = sql`SELECT * FROM (SELECT id, genres, ${HINTS} AS hints FROM tracks)
  WHERE genres IS NOT NULL OR hints IS NOT NULL`;

export const mixSongsPage = (
  db: LibraryDatabase,
  after: number,
  { genres = true }: { readonly genres?: boolean } = {},
  rows: Rows = 128,
) => {
  const songs = songRows(
    db,
    "library",
    sql`WHERE "tracks"."id" > ${after} ORDER BY "tracks"."id" ${limited(rows)}`,
  );
  if (!genres) return songs;
  const end = songs.at(-1)?.id;
  if (end === undefined) return songs;
  return withGenres(
    db,
    songs,
    rows === null
      ? sql`${TAGGED} ORDER BY id`
      : sql`SELECT id, genres, ${HINTS} AS hints FROM tracks
          WHERE id > ${after} AND id <= ${end} ORDER BY id`,
  );
};

/**
 * [songs] with the multi-value genre tags and the genre hints [tagged] reads (`id`, `genres`,
 * `hints`) on those that have some: a hint is a provisional classification's genre, for Magic
 * Queue and the Genre mixes alone.
 */
const withGenres = (
  db: LibraryDatabase,
  songs: ReturnType<typeof songRows>,
  tagged: SQL,
): (ReturnType<typeof songRows>[number] & {
  readonly genres?: readonly string[];
  readonly genreHints?: readonly string[];
})[] => {
  const genres = new Map(
    db
      .all<{ id: number; genres: string | null; hints: string | null }>(tagged)
      .map((row) => [row.id, [readStoredGenres(row.genres), readGenreHints(row.hints)]] as const),
  );
  return songs.map((song) => {
    const [values = [], hints = []] = genres.get(song.id) ?? [];
    if (values.length === 0 && hints.length === 0) return song;
    return {
      ...song,
      ...(values.length === 0 ? {} : { genres: values }),
      ...(hints.length === 0 ? {} : { genreHints: hints }),
    };
  });
};

/**
 * Every Library song as `mixSongs` gives them, in the song list's order (title, artist, path,
 * each BINARY, then id): SQLite orders them, where Home's mix inputs sorted a copy (#1588).
 */
export const mixSongsInOrder = (db: LibraryDatabase) =>
  withGenres(
    db,
    songRows(
      db,
      "library",
      sql`ORDER BY "tracks"."title_sort", "artists"."sort", "tracks"."path", "tracks"."id"`,
    ),
    TAGGED,
  );

/**
 * The song list as `listSongs` read it ([songs]) with `mixSongs`' genre tags, in
 * `mixSongsInOrder`'s order: songs tied on title, artist and path go by id. Home's mix inputs
 * take the shared song list this way when no write came after it (#1588).
 */
export const mixSongsOfList = (db: LibraryDatabase, songs: ReturnType<typeof songRows>) =>
  withGenres(db, tiedById(songs), TAGGED);

/** [songs] (in the song list's order) with each run tied on title, artist and path by id. */
const tiedById = (songs: ReturnType<typeof songRows>) => {
  const tied = (a: (typeof songs)[number], b: (typeof songs)[number]) =>
    a.titleSort === b.titleSort && a.artistSort === b.artistSort && a.path === b.path;
  let out: typeof songs | null = null;
  for (let start = 0; start < songs.length;) {
    let end = start + 1;
    while (end < songs.length && tied(songs[start]!, songs[end]!)) end++;
    if (end - start > 1) {
      out ??= [...songs];
      const run = out.slice(start, end).sort((a, b) => a.id - b.id);
      out.splice(start, run.length, ...run);
    }
    start = end;
  }
  return out ?? songs;
};
/** Every Library song, as `mixSongsPage` gives them page by page. */
export const mixSongs = (db: LibraryDatabase, options: { readonly genres?: boolean } = {}) =>
  mixSongsPage(db, 0, options, null);
const mixArtistsWhere = (after: number, order: SQL): SQL => sql`
  SELECT a.id, a.name, a.sort,
    (SELECT count(*) FROM albums WHERE album_artist_id = a.id) AS albumCount,
    (SELECT count(*) FROM (
      SELECT track_id FROM track_artists WHERE artist_id = a.id
      UNION
      SELECT t.id FROM album_artists aa JOIN tracks t ON t.album_id = aa.album_id WHERE aa.artist_id = a.id
    )) AS trackCount,
    art.thumb_path AS thumbPath, art.path AS artworkPath
  FROM artists a LEFT JOIN artwork art ON art.hash = a.artwork_hash
  WHERE a.id > ${after} AND (
    EXISTS(SELECT 1 FROM track_artists WHERE artist_id = a.id)
    OR EXISTS(SELECT 1 FROM album_artists aa JOIN tracks t ON t.album_id = aa.album_id WHERE aa.artist_id = a.id)
  ) ${order}`;
export const mixArtistsPage = (db: LibraryDatabase, after: number, rows: Rows = 128): ArtistRow[] =>
  db.all<ArtistRow>(mixArtistsWhere(after, sql`ORDER BY a.id ${limited(rows)}`));
/** Every artist with a song, as `mixArtistsPage` gives them page by page. */
export const mixArtists = (db: LibraryDatabase): ArtistRow[] => mixArtistsPage(db, 0, null);
/** Every artist with a song as `mixArtists` gives them, by sort name (BINARY) then id (#1588). */
export const mixArtistsInOrder = (db: LibraryDatabase): ArtistRow[] =>
  db.all<ArtistRow>(mixArtistsWhere(0, sql`ORDER BY a.sort, a.id`));
export interface MixHistoryRow {
  readonly id: number;
  readonly trackId: number;
  readonly recordingKey: string | null;
  readonly counted: number;
  readonly startedAt: number;
  readonly listenedMs: number;
}
export const mixHistoryPage = (db: LibraryDatabase, after: number): MixHistoryRow[] =>
  db.all<MixHistoryRow>(sql`
  SELECT id, track_id AS trackId, recording_key AS recordingKey, counted, started_at AS startedAt, listened_ms AS listenedMs
  FROM play_events WHERE id > ${after} AND track_id IS NOT NULL ORDER BY id LIMIT 128`);

/** A Library song's counted plays that started by a moment, as the play history adds them up. */
export interface MixPlayTotal {
  readonly trackId: number;
  readonly countedPlays: number;
  readonly listenedMs: number;
  readonly latestPlayAt: number;
}

/**
 * Each song's counted plays started by [now], summed by SQLite over
 * `mixHistoryPage`'s rows instead of walked in JS: one row per song, by id.
 */
export const mixPlayTotals = (db: LibraryDatabase, now: number): MixPlayTotal[] =>
  db.all<MixPlayTotal>(sql`
  SELECT track_id AS trackId, count(*) AS countedPlays, sum(listened_ms) AS listenedMs,
    max(started_at) AS latestPlayAt
  FROM play_events WHERE track_id IS NOT NULL AND counted AND started_at <= ${now}
  GROUP BY track_id ORDER BY track_id`);

/** The recording keys of `mixHistoryPage`'s rows, each once. */
export const mixPlayedRecordingKeys = (db: LibraryDatabase): string[] =>
  db
    .all<{ key: string }>(
      sql`SELECT DISTINCT recording_key AS key FROM play_events
        WHERE track_id IS NOT NULL AND recording_key IS NOT NULL`,
    )
    .map((row) => row.key);

const streamedRow = pageRows(
  (row: { cursor: number; song: string; plays: number; firstPlayedAt: number }) => {
    const song = readPlaylistYtSong(row.song);
    return song === null ? [] : [{ song, plays: row.plays, firstPlayedAt: row.firstPlayedAt }];
  },
);
export const mixStreamedPage = (db: LibraryDatabase, after: number, limit: Rows = 128) =>
  readPage(
    db,
    limit,
    sql`SELECT rowid AS cursor, song, plays, first_played_at AS firstPlayedAt
      FROM streamed_songs WHERE rowid > ${after} ORDER BY rowid`,
    streamedRow,
  );
/** Every song streamed before streamed plays were recorded, as `mixStreamedPage` pages them. */
export const mixStreamed = (db: LibraryDatabase) => mixStreamedPage(db, 0, null).rows;
/** One video's streamed plays under one recording key, as `streamed_totals` keeps them. */
export interface MixStreamedPlays {
  readonly videoId: string;
  readonly recordingKey: string | null;
  /** The Library song its plays are now (`streamedTrack`), or null. */
  readonly trackId: number | null;
  /** That Library song's artists ([id, sort]), credit order; none without one. */
  readonly credits: readonly (readonly [number, string])[];
  /** Every play, counted or not. */
  readonly plays: number;
  readonly countedPlays: number;
  /** Time listened over its counted plays. */
  readonly countedListenedMs: number;
  /** When its latest counted play started; 0 without one. */
  readonly latestPlayAt: number;
  readonly firstPlayedAt: number;
  /** The song as its latest play queued it, null when no play kept it. */
  readonly song: YtAlbumSong | null;
}

/** A `streamed_totals` row with its credits decoded, and its cursor. */
const streamedPlaysRow = (
  row: Omit<MixStreamedPlays, "credits" | "song"> & { cursor: number; credits: string },
): { readonly cursor: number; readonly plays: Omit<MixStreamedPlays, "song"> } => ({
  cursor: row.cursor,
  plays: {
    videoId: row.videoId,
    recordingKey: row.recordingKey,
    trackId: row.trackId,
    credits: JSON.parse(row.credits) as [number, string][],
    plays: row.plays,
    countedPlays: row.countedPlays,
    countedListenedMs: row.countedListenedMs,
    latestPlayAt: row.latestPlayAt,
    firstPlayedAt: row.firstPlayedAt,
  },
});

/** The streamed plays from the kept per-video totals, never the play history itself. */
export const mixStreamedPlaysPage = (db: LibraryDatabase, after: number, limit: Rows = 128) => {
  const track = streamedTrack(
    sql`streamed_totals.video_id`,
    sql`nullif(streamed_totals.recording_key, '')`,
  );
  const rows = decodedRows(
    db,
    sql`
    SELECT rowid AS cursor, video_id AS "videoId", nullif(recording_key, '') AS "recordingKey",
      ${track} AS "trackId", plays, counted_plays AS "countedPlays",
      counted_listened_ms AS "countedListenedMs", coalesce(last_counted_at, 0) AS "latestPlayAt",
      (SELECT min(started_at) FROM play_events
        WHERE play_events.video_id = streamed_totals.video_id) AS "firstPlayedAt",
      coalesce((SELECT json_group_array(json_array(ar.id, ar.sort)) FROM (
        SELECT artist_id FROM track_artists WHERE track_artists.track_id = ${track}
        ORDER BY position
      ) c JOIN artists ar ON ar.id = c.artist_id), '[]') AS credits
    FROM streamed_totals WHERE rowid > ${after} ORDER BY rowid ${limited(limit)}`,
    streamedPlaysRow,
  );
  const songs = streamedSongsOf(
    db,
    rows.map((row) => row.plays.videoId),
  );
  return {
    rows: rows.map(({ plays }): MixStreamedPlays => ({
      ...plays,
      song: songs.get(plays.videoId) ?? null,
    })),
    next: limit === null ? null : (rows.at(-1)?.cursor ?? null),
  };
};
/** Every video's kept streamed plays, as `mixStreamedPlaysPage` pages them. */
export const mixStreamedPlays = (db: LibraryDatabase): MixStreamedPlays[] =>
  mixStreamedPlaysPage(db, 0, null).rows;

/**
 * The credits of a page of Library songs and of their albums' artists, as
 * written: what Core's `creditSplitter` splits streamed credits with.
 */
const creditNamesRow = pageRows(
  (row: {
    cursor: number;
    credit: string;
    stored: string | null;
    albumCredit: string | null;
    albumStored: string | null;
  }) => [
    ...readCredits(row.credit, row.stored),
    ...(row.albumCredit === null ? [] : readCredits(row.albumCredit, row.albumStored)),
  ],
);
export const mixCreditNamesPage = (db: LibraryDatabase, after: number, limit: Rows = 128) =>
  readPage(
    db,
    limit,
    sql`SELECT t.id AS cursor, t.artist_credit AS credit, t.artist_credits AS stored,
      al.album_artist_credit AS "albumCredit", al.album_artist_credits AS "albumStored"
    FROM tracks t LEFT JOIN albums al ON al.id = t.album_id
    WHERE t.id > ${after} ORDER BY t.id`,
    creditNamesRow,
  );
/** Every Library song's credits, as `mixCreditNamesPage` pages them. */
export const mixCreditNames = (db: LibraryDatabase): string[] =>
  mixCreditNamesPage(db, 0, null).rows;

const playlistedRow = pageRows((row: { cursor: number; song: string; addedAt: number }) => {
  const song = readPlaylistEntrySong(row.song);
  return song === null ? [] : [{ song, addedAt: row.addedAt }];
});
export const mixPlaylistedPage = (db: LibraryDatabase, after: number, limit: Rows = 128) =>
  readPage(
    db,
    limit,
    sql`SELECT pi.id AS cursor, pi.yt_song AS song, pi.added_at AS addedAt
    FROM playlist_items pi JOIN playlists p ON p.id = pi.playlist_id
    WHERE pi.id > ${after} AND pi.yt_song IS NOT NULL AND NOT pi.deleted AND NOT p.deleted
    ORDER BY pi.id`,
    playlistedRow,
  );
/** Every playlist entry that isn't a Library song, as `mixPlaylistedPage` pages them. */
export const mixPlaylisted = (db: LibraryDatabase) => mixPlaylistedPage(db, 0, null).rows;

/** Credits per played track, including deleted songs while their album/artist remains. */
export const mixCreditPage = (db: LibraryDatabase, after: number, limit: Rows = 128) =>
  db.all<{ id: number; credits: string }>(sql`
  SELECT pt.track_id AS id, coalesce((SELECT json_group_array(json_array(ar.id, ar.sort)) FROM (
    SELECT artist_id FROM track_artists WHERE track_id = pt.track_id
    UNION ALL SELECT artist_id FROM deleted_track_artists WHERE track_id = pt.track_id
  ) c JOIN artists ar ON ar.id = c.artist_id), '[]') AS credits
  FROM play_totals pt LEFT JOIN tracks t ON t.id = pt.track_id
  JOIN albums al ON al.id = coalesce(t.album_id, pt.album_id)
  WHERE pt.track_id > ${after} ORDER BY pt.track_id ${limited(limit)}`);
/** Every played song's credits, as `mixCreditPage` pages them. */
export const mixCredits = (db: LibraryDatabase) => mixCreditPage(db, 0, null);

/*
 * The reads a kept Home mix build takes after a write (#1553): only the songs
 * a play touched, or the playlists an edit touched, never the whole source.
 */

/**
 * The rows [read] gives for [ids], in runs of ids a statement can bind, the
 * ids ascending and each once: a read ordered by its id gives them in order.
 */
const inRuns = <R>(ids: readonly number[], read: (list: SQL) => R[]): R[] =>
  chunks([...new Set(ids)].sort((a, b) => a - b)).flatMap((run) =>
    read(
      sql.join(
        run.map((id) => sql`${id}`),
        sql`, `,
      ),
    ),
  );

/** `mixPlayTotals`' rows for the songs [trackIds] alone. */
export const mixPlayTotalsOf = (
  db: LibraryDatabase,
  now: number,
  trackIds: readonly number[],
): MixPlayTotal[] =>
  inRuns(trackIds, (list) =>
    db.all<MixPlayTotal>(sql`
  SELECT track_id AS trackId, count(*) AS countedPlays, sum(listened_ms) AS listenedMs,
    max(started_at) AS latestPlayAt
  FROM play_events WHERE track_id IN (${list}) AND counted AND started_at <= ${now}
  GROUP BY track_id ORDER BY track_id`),
  );

/** The recording keys of the plays of the songs [trackIds], each once. */
export const mixPlayedRecordingKeysOf = (
  db: LibraryDatabase,
  trackIds: readonly number[],
): string[] => [
  ...new Set(
    inRuns(trackIds, (list) =>
      db.all<{ key: string }>(
        sql`SELECT DISTINCT recording_key AS key FROM play_events
        WHERE track_id IN (${list}) AND recording_key IS NOT NULL`,
      ),
    ).map((row) => row.key),
  ),
];

/** `mixCredits`' rows for the played songs [trackIds] alone. */
export const mixCreditsOf = (db: LibraryDatabase, trackIds: readonly number[]) =>
  inRuns(trackIds, (list) =>
    db.all<{ id: number; credits: string }>(sql`
  SELECT pt.track_id AS id, coalesce((SELECT json_group_array(json_array(ar.id, ar.sort)) FROM (
    SELECT artist_id FROM track_artists WHERE track_id = pt.track_id
    UNION ALL SELECT artist_id FROM deleted_track_artists WHERE track_id = pt.track_id
  ) c JOIN artists ar ON ar.id = c.artist_id), '[]') AS credits
  FROM play_totals pt LEFT JOIN tracks t ON t.id = pt.track_id
  JOIN albums al ON al.id = coalesce(t.album_id, pt.album_id)
  WHERE pt.track_id IN (${list}) ORDER BY pt.track_id`),
  );

/** A `mixPlaylisted` entry with its row id (its place in that read) and its playlist. */
export interface MixPlaylistedRow {
  readonly id: number;
  readonly playlistId: number;
  readonly entry: ReturnType<typeof mixPlaylisted>[number];
}

const keptPlaylistRow = ([
  id,
  playlistId,
  raw,
  addedAt,
]: readonly unknown[]): MixPlaylistedRow | null => {
  const song = readPlaylistEntrySong(raw as string);
  return song === null
    ? null
    : {
        id: id as number,
        playlistId: playlistId as number,
        entry: { song, addedAt: addedAt as number },
      };
};

/**
 * Mixes keep the first occurrence and newest addition of a song. Collapse
 * identical entries within each playlist so edits can still replace one
 * playlist at a time. Bind the selection once to keep global row order in SQL.
 */
export const mixPlaylistedRowsOf = (
  db: LibraryDatabase,
  playlistIds: readonly number[] | null,
): MixPlaylistedRow[] => {
  if (playlistIds?.length === 0) return [];
  const selected =
    playlistIds === null
      ? sql``
      : sql`AND pi.playlist_id IN (SELECT value FROM json_each(${JSON.stringify(playlistIds)}))`;
  return decodedValues(
    db,
    sql`
    SELECT min(pi.id), pi.playlist_id, pi.yt_song, max(pi.added_at)
    FROM playlist_items pi JOIN playlists p ON p.id = pi.playlist_id
    WHERE pi.yt_song IS NOT NULL AND NOT pi.deleted AND NOT p.deleted ${selected}
    GROUP BY pi.playlist_id, pi.yt_song ORDER BY min(pi.id)`,
    keptPlaylistRow,
  ).filter((row) => row !== null);
};
