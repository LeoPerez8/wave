/**
 * Daily mixes page their Library and history by INTEGER PRIMARY KEY, never
 * OFFSET. Home's mix build reads each source whole, in one read off the JS
 * thread (#1348, #1351): the readers below without `Page` give the same rows
 * in the same order as every page of their page reader.
 */
import {
  readStoredGenres,
  readPlaylistEntrySong,
  type BesideGenre,
  type YtAlbumSong,
} from "@wave/core";
import { sql, type SQL } from "drizzle-orm";
import { chunks } from "./chunks.ts";
import { readCredits } from "./credits.ts";
import type { LibraryDatabase } from "./database.ts";
import { decodedRows, decodedValues } from "./offThreadReads.ts";
import {
  besideGenreColumn,
  readBesideGenre,
  readGenreHints,
  trackGenreHintsColumn,
  withBesideGenres,
} from "./genreClassifications.ts";
import { songFileSql } from "./songs.ts";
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

/**
 * What `withGenres` reads of each song: its multi-value genre tag, its genre hints
 * (`trackGenreHintsColumn`) and the precise genre beside its tag (`besideGenreColumn`).
 */
const GENRE_COLUMNS = sql`id, genres, ${trackGenreHintsColumn(sql`tracks.id`)} AS hints,
  ${besideGenreColumn(sql`tracks.id`)} AS beside`;

/** `GENRE_COLUMNS` of every song that has any. */
const TAGGED = sql`SELECT * FROM (SELECT ${GENRE_COLUMNS} FROM tracks)
  WHERE genres IS NOT NULL OR hints IS NOT NULL OR beside IS NOT NULL`;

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
  if (!genres) return withBesideGenres(db, songs);
  const end = songs.at(-1)?.id;
  if (end === undefined) return songs;
  return withGenres(
    db,
    songs,
    rows === null
      ? sql`${TAGGED} ORDER BY id`
      : sql`SELECT ${GENRE_COLUMNS} FROM tracks
          WHERE id > ${after} AND id <= ${end} ORDER BY id`,
  );
};

/**
 * [songs] with what [tagged] reads of their genres (`GENRE_COLUMNS`) on those that have some: a
 * hint (a provisional classification's genre) and the genre beside a tag are for what ranks and
 * picks alone.
 */
const withGenres = (
  db: LibraryDatabase,
  songs: ReturnType<typeof songRows>,
  tagged: SQL,
): (ReturnType<typeof songRows>[number] & {
  readonly genres?: readonly string[];
  readonly genreHints?: readonly string[];
  readonly besideGenre?: BesideGenre;
})[] => {
  const rows = new Map(
    db
      .all<{
        id: number;
        genres: string | null;
        hints: string | null;
        beside: string | null;
      }>(tagged)
      .map((row) => [row.id, row] as const),
  );
  return songs.map((song) => {
    const row = rows.get(song.id);
    if (row === undefined) return song;
    const genres = readStoredGenres(row.genres);
    const genreHints = readGenreHints(row.hints);
    const besideGenre = readBesideGenre(row.beside);
    if (genres.length === 0 && genreHints.length === 0 && besideGenre === null) return song;
    return {
      ...song,
      ...(genres.length === 0 ? {} : { genres }),
      ...(genreHints.length === 0 ? {} : { genreHints }),
      ...(besideGenre === null ? {} : { besideGenre }),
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
  FROM play_events WHERE id > ${after} AND track_id IS NOT NULL AND NOT removed ORDER BY id LIMIT 128`);

/**
 * A song's counted plays that started by a moment, as the play history adds them up: by the
 * file it shows as ([trackId], `songFileSql`), or, for a song with no file left, its song id
 * negated (it counts for the artists it keeps, `mixCredits`, and is no Library song). Its plays
 * from a stream are its `mixStreamedPlays`' instead.
 */
export interface MixPlayTotal {
  readonly trackId: number;
  readonly countedPlays: number;
  readonly listenedMs: number;
  readonly latestPlayAt: number;
}

/** The id a mix's song rows go by: its file's, else its song's negated (`MixPlayTotal`). */
const shownId = (songId: SQL): SQL<number> => sql`coalesce(${songFileSql(songId)}, -${songId})`;

/** The songs of the Library files [list] (a list of SQL values), as `song_files` keeps them. */
const songsOfFiles = (list: SQL): SQL =>
  sql`SELECT song_id FROM song_files WHERE track_id IN (${list})`;

/** `mixPlayTotals`' statement, of the songs [songs] selects (every song without). */
const playTotalsOf = (now: number, songs?: SQL): SQL => sql`
  WITH sums AS (
    SELECT song_id, count(*) AS plays, sum(listened_ms) AS listened, max(started_at) AS latest
    FROM play_events WHERE song_id IS NOT NULL AND video_id IS NULL AND counted
      AND NOT removed
      AND started_at <= ${now} ${songs === undefined ? sql`` : sql`AND song_id IN (${songs})`}
    GROUP BY song_id)
  SELECT ${shownId(sql`sums.song_id`)} AS "trackId", plays AS "countedPlays",
    listened AS "listenedMs", latest AS "latestPlayAt"
  FROM sums ORDER BY 1`;

/**
 * Each song's counted plays started by [now] (but its streams'), summed by SQLite instead of
 * walked in JS: one row per song, by the id it goes by, ascending.
 */
export const mixPlayTotals = (db: LibraryDatabase, now: number): MixPlayTotal[] =>
  db.all<MixPlayTotal>(playTotalsOf(now));

/** The recording keys of the songs' plays (but their streams', `mixStreamedPlays`'), each once. */
export const mixPlayedRecordingKeys = (db: LibraryDatabase): string[] =>
  db
    .all<{ key: string }>(
      sql`SELECT DISTINCT recording_key AS key FROM play_events
        WHERE video_id IS NULL AND recording_key IS NOT NULL AND NOT removed`,
    )
    .map((row) => row.key);

/**
 * One song's streamed plays (#2468: a song's, by every video it streamed as), from the kept song
 * totals' songs.
 */
export interface MixStreamedPlays {
  /** The video it was last streamed as. */
  readonly videoId: string;
  /** Its latest stream's recording key. */
  readonly recordingKey: string | null;
  /** The Library file it shows as (`songFileSql`), or null. */
  readonly trackId: number | null;
  /**
   * The Library artists ([id, sort]) its own credit names (`songCreditLinks`), credit order; none
   * for a streamed song with no file, which Core credits.
   */
  readonly credits: readonly (readonly [number, string])[];
  /** Every streamed play, counted or not. */
  readonly plays: number;
  readonly countedPlays: number;
  /** Time listened over its counted streamed plays. */
  readonly countedListenedMs: number;
  /** When its latest counted streamed play started; 0 without one. */
  readonly latestPlayAt: number;
  readonly firstPlayedAt: number;
  /** The song as its latest play queued it, null when no play kept it. */
  readonly song: YtAlbumSong | null;
}

/** What names no artist: most streamed songs' credits, which Core works out. */
const NO_CREDITS: MixStreamedPlays["credits"] = [];

/**
 * A row (in `mixStreamedPlaysPage`'s select order) with its credits and song decoded, and its
 * cursor: all of a row's work, which a replay does in steps.
 */
const streamedPlaysRow = ([
  cursor,
  videoId,
  recordingKey,
  trackId,
  plays,
  countedPlays,
  countedListenedMs,
  latestPlayAt,
  firstPlayedAt,
  credits,
  song,
]: readonly unknown[]): { readonly cursor: number; readonly plays: MixStreamedPlays } => ({
  cursor: cursor as number,
  plays: {
    videoId: videoId as string,
    recordingKey: recordingKey as string | null,
    trackId: trackId as number | null,
    credits: credits === "[]" ? NO_CREDITS : (JSON.parse(credits as string) as [number, string][]),
    plays: plays as number,
    countedPlays: countedPlays as number,
    countedListenedMs: countedListenedMs as number,
    latestPlayAt: latestPlayAt as number,
    firstPlayedAt: firstPlayedAt as number,
    song: song === null ? null : (JSON.parse(song as string) as YtAlbumSong | null),
  },
});

/**
 * The Library artists ([id, sort], credit order) the song [songId] with its file [file] and its
 * credit's [source] counts for, as a JSON array: its own credit (`songCreditLinks`), none for a
 * streamed song with no file.
 */
const creditsJson = (songId: SQL, file: SQL, source: SQL): SQL => sql`coalesce(CASE
  WHEN ${file} IS NOT NULL THEN (SELECT json_group_array(json_array(ar.id, ar.sort)) FROM (
    SELECT artist_id FROM track_artists WHERE track_id = ${file} ORDER BY position
  ) c JOIN artists ar ON ar.id = c.artist_id)
  WHEN ${source} <> 'stream' THEN (SELECT json_group_array(json_array(ar.id, ar.sort)) FROM (
    SELECT artist_key, position FROM song_artists WHERE song_id = ${songId} ORDER BY position
  ) c JOIN artists ar ON ar.key = c.artist_key)
  END, '[]')`;

/** The streamed plays of each played song that has some, by song id, never the history whole. */
export const mixStreamedPlaysPage = (db: LibraryDatabase, after: number, limit: Rows = 128) => {
  const stream = (column: string, rest = sql``) =>
    sql`(SELECT ${sql.raw(column)} FROM play_events
      WHERE song_id = t.song_id AND video_id IS NOT NULL AND NOT removed ${rest})`;
  const latest = sql`ORDER BY started_at DESC LIMIT 1`;
  // One statement walking the totals by song id: each column an indexed lookup of its song's.
  const track = songFileSql(sql`t.song_id`);
  const rows = decodedValues(
    db,
    sql`
    SELECT p.*, (SELECT streamed_song FROM play_events
        WHERE video_id = p."videoId" AND streamed_song IS NOT NULL
        ORDER BY started_at DESC LIMIT 1) AS song
    FROM (SELECT t.song_id AS cursor, ${stream("video_id", latest)} AS "videoId",
      ${stream("recording_key", latest)} AS "recordingKey", ${track} AS "trackId",
      ${stream("count(*)")} AS plays, ${stream("count(*)", sql`AND counted`)} AS "countedPlays",
      ${stream("coalesce(sum(listened_ms), 0)", sql`AND counted`)} AS "countedListenedMs",
      ${stream("coalesce(max(started_at), 0)", sql`AND counted`)} AS "latestPlayAt",
      ${stream("min(started_at)")} AS "firstPlayedAt",
      ${creditsJson(sql`t.song_id`, track, sql`s.credit_source`)} AS credits
    FROM song_totals AS t JOIN songs AS s ON s.id = t.song_id
    WHERE t.song_id > ${after}
      AND EXISTS (SELECT 1 FROM play_events WHERE song_id = t.song_id AND video_id IS NOT NULL
        AND NOT removed)
    ORDER BY t.song_id ${limited(limit)}) AS p ORDER BY p.cursor`,
    streamedPlaysRow,
  );
  // Only a video whose plays kept no song (another phone's) is made from a snapshot: asking for
  // every song again by video read and mapped the thousands of rows twice.
  const unkept = rows.flatMap(({ plays }) => (plays.song === null ? [plays.videoId] : []));
  const songs = unkept.length === 0 ? null : streamedSongsOf(db, unkept);
  return {
    rows: rows.map(({ plays }): MixStreamedPlays =>
      plays.song !== null || songs === null
        ? plays
        : { ...plays, song: songs.get(plays.videoId) ?? null },
    ),
    next: limit === null ? null : (rows.at(-1)?.cursor ?? null),
  };
};
/** Every song's streamed plays, as `mixStreamedPlaysPage` pages them. */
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

/** `mixCredits`' rows of the played songs [where] picks of `song_totals AS t`, by song id. */
const creditsOf = (where: SQL, limit: Rows) => {
  // Read twice, each an indexed lookup: one statement walking the totals, no page to build first.
  const track = songFileSql(sql`t.song_id`);
  return sql`
  SELECT coalesce(${track}, -t.song_id) AS id,
    ${creditsJson(sql`t.song_id`, track, sql`s.credit_source`)} AS credits
  FROM song_totals AS t JOIN songs AS s ON s.id = t.song_id
  WHERE ${where} ORDER BY t.song_id ${limited(limit)}`;
};

/**
 * The Library artists each played song counts for (`mixPlayTotals`' rows, by the id they go
 * by), a page of songs at a time by song id: a song with no file left counts for those it keeps.
 */
export const mixCreditPage = (db: LibraryDatabase, after: number, limit: Rows = 128) =>
  db.all<{ id: number; credits: string }>(creditsOf(sql`t.song_id > ${after}`, limit));
/** Every played song's credits, as `mixCreditPage` pages them, ascending by the id they go by. */
export const mixCredits = (db: LibraryDatabase) =>
  db.all<{ id: number; credits: string }>(
    sql`SELECT * FROM (${creditsOf(sql`true`, null)}) ORDER BY id`,
  );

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

/**
 * `mixPlayTotals`' rows for the songs of the Library files [trackIds] alone: by the id each goes
 * by, which may be another of its files' (the first) or, with none left, its song's.
 */
export const mixPlayTotalsOf = (
  db: LibraryDatabase,
  now: number,
  trackIds: readonly number[],
): MixPlayTotal[] =>
  inRuns(trackIds, (list) => db.all<MixPlayTotal>(playTotalsOf(now, songsOfFiles(list)))).sort(
    (a, b) => a.trackId - b.trackId,
  );

/** The recording keys of the plays of the songs of the Library files [trackIds], each once. */
export const mixPlayedRecordingKeysOf = (
  db: LibraryDatabase,
  trackIds: readonly number[],
): string[] => [
  ...new Set(
    inRuns(trackIds, (list) =>
      db.all<{ key: string }>(
        sql`SELECT DISTINCT recording_key AS key FROM play_events
        WHERE song_id IN (${songsOfFiles(list)}) AND video_id IS NULL
          AND recording_key IS NOT NULL AND NOT removed`,
      ),
    ).map((row) => row.key),
  ),
];

/** `mixCredits`' rows for the songs of the Library files [trackIds] alone, by the id each goes by. */
export const mixCreditsOf = (db: LibraryDatabase, trackIds: readonly number[]) =>
  inRuns(trackIds, (list) =>
    db.all<{ id: number; credits: string }>(
      creditsOf(sql`t.song_id IN (${songsOfFiles(list)})`, null),
    ),
  ).sort((a, b) => a.id - b.id);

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
