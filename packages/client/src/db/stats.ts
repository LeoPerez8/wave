import { streamedSongGenres } from "./streamedGenres.ts";
/**
 * The play totals Stats ranks, as thin queries over the library database:
 * they only filter (counted plays in a window) and sum, by song (#2468): every
 * play of a song counts for it, from its files past and present, its streams
 * and other phones. A song shows as its file, else its stream; its plays count
 * for every artist its own credit names (`songCredits.ts`), so a
 * collaboration counts for each of them. Grouping into albums and artists, ordering and the
 * cut-off are Core's (`albumPlayTotals`, `artistPlayTotals`, `rankPlays`); so
 * are the all-time listening totals (`listeningTotals`) summed from
 * `songListening`, or from `artistPlays` for one artist's page. Kept free of
 * Expo so the store tests run them against a real SQLite (`testDatabase.ts`).
 */
import {
  readStoredGenres,
  snapshotSongRef,
  type ArtistFirstPlay,
  type ArtistStatsInput,
  type CountedListening,
  type CreditedPlayTotals,
  type PlayTotals,
  type RecapSongGenre,
  type SongListening,
  type SongPlayTotals,
  type StatsWindow,
} from "@wave/core";
import { and, eq, sql, type SQL } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import {
  keptCreditedPlayTotals,
  keptSongPlayTotals,
  keptSongSums,
  keptTotalsSettled,
} from "./keptPlayTotals.ts";
import { decodedRows } from "./offThreadReads.ts";
import * as schema from "./schema.ts";
import { songCreditLinks, songsCrediting as creditedSongsOf, songSources } from "./songCredits.ts";
import {
  firstPlaySql,
  resolvesCredits,
  resolvesCreditsSql,
  songFileSql,
  songVideoSql,
  songRankings,
} from "./songs.ts";

/**
 * The Library song [videoId]'s streamed entries are, or null: the song with that video id (a
 * download of it), else the one with the same [recordingKey]. What a playlist's or favorite's
 * YT Music entry counts as (plays count by song, `play_events.song_id`).
 */
export const streamedTrack = (videoId: SQL, recordingKey: SQL): SQL<number | null> => sql`coalesce(
  (SELECT min(id) FROM tracks WHERE tracks.video_id = ${videoId}),
  (SELECT min(id) FROM tracks WHERE tracks.recording_key = ${recordingKey}))`;

/**
 * Each song's counted plays within [window] (`song_id`, `plays`, `listened`, `latest`), every
 * play of the song counted (its files past and present, its streams, other phones'); with
 * [songs] (a statement of song ids), only theirs. All time reads the totals `song_totals` keeps
 * rather than the history: only a song with a counted play stamped after [window.to] (another
 * phone's clock ahead) has its plays summed again, through the plays' song index.
 */
export const songPlaysIn = (window: StatsWindow, songs?: SQL): SQL => {
  const only = (column: SQL) => (songs === undefined ? sql`` : sql`AND ${column} IN (${songs})`);
  return window.from === null
    ? sql`
  SELECT song_id, counted_plays AS plays, counted_listened_ms AS listened,
    last_counted_at AS latest
  FROM song_totals WHERE counted_plays > 0 AND last_counted_at <= ${window.to}
    ${only(sql`song_totals.song_id`)}
  UNION ALL
  SELECT e.song_id, count(*), sum(e.listened_ms), max(e.started_at)
  FROM song_totals AS kept CROSS JOIN play_events AS e ON e.song_id = kept.song_id
  WHERE kept.last_counted_at > ${window.to} AND e.counted AND NOT e.removed AND e.started_at <= ${window.to}
    ${only(sql`kept.song_id`)}
  GROUP BY e.song_id`
    : sql`
  SELECT song_id, count(*) AS plays, sum(listened_ms) AS listened, max(started_at) AS latest
  FROM play_events WHERE counted AND NOT removed AND started_at BETWEEN ${window.from} AND ${window.to}
    AND song_id IS NOT NULL ${only(sql`play_events.song_id`)}
  GROUP BY song_id`;
};

/**
 * Each song's counted plays within `window`, in no order: every play of the song, shown by its
 * file while it has one, else by its stream (`songRankings`).
 */
export const songPlayTotals = (
  db: LibraryDatabase,
  window: StatsWindow,
  limit?: number,
): SongPlayTotals[] => keptSongPlayTotals(db, window, limit) ?? summedSongPlayTotals(db, window);

export interface GenreSongCount {
  readonly id: number | string;
  readonly countedPlays: number;
}

export const genreCountsOf = (totals: readonly SongPlayTotals[]): GenreSongCount[] =>
  totals.map(({ song, countedPlays }) => ({
    id: song.kind === "library" ? song.id : song.videoId,
    countedPlays,
  }));

/** Genre shares need the displayed song id and count, without titles or sort keys. */
export const genreSongCounts = (db: LibraryDatabase, window: StatsWindow): GenreSongCount[] => {
  if (!keptTotalsSettled(db)) return genreCountsOf(summedSongPlayTotals(db, window));
  const totals = keptSongSums(window);
  if (totals === null) return [];
  return db
    .all<{ id: number; countedPlays: number; file: number | null; video: string | null }>(
      sql`WITH t AS MATERIALIZED (${totals}),
      s AS (SELECT CAST(substr(entity, 3) AS integer) AS id, "countedPlays" FROM t),
      f AS MATERIALIZED (SELECT id, "countedPlays", ${songFileSql(sql`s.id`)} AS file FROM s)
      SELECT id, "countedPlays", file, CASE WHEN file IS NULL THEN ${songVideoSql(sql`f.id`)} END AS video FROM f`,
    )
    .map(({ id, countedPlays, file, video }) => {
      const ref = file ?? video;
      if (ref !== null) return { id: ref, countedPlays };
      const snapshot = snapshotSongRef(id);
      return { id: snapshot.kind === "library" ? snapshot.id : snapshot.videoId, countedPlays };
    });
};

/** `songPlayTotals` summed from the plays: what the kept totals are checked against and read while they settle. */
export const summedSongPlayTotals = (db: LibraryDatabase, window: StatsWindow): SongPlayTotals[] =>
  songRankings(
    db,
    sql`SELECT song_id AS "songId", plays AS "countedPlays", listened AS "listenedMs",
      latest AS "latestPlayAt" FROM (${songPlaysIn(window)})`,
  );

/**
 * Each Library song's counted plays within `window`, by the file it shows as (a song with two
 * copies counts once, by its first), in no order; with [trackIds], only those files' songs'
 * (each read through the plays' song index, so a few songs don't cost the whole history).
 */
export const trackPlayTotals = (
  db: LibraryDatabase,
  window: StatsWindow,
  trackIds?: readonly number[],
): PlayTotals[] => {
  const read = (only?: readonly number[]) => {
    const list =
      only === undefined
        ? undefined
        : sql.join(
            only.map((id) => sql`${id}`),
            sql`, `,
          );
    return db.all<PlayTotals>(
      sql`WITH plays AS (${songPlaysIn(
        window,
        list === undefined
          ? undefined
          : sql`SELECT song_id FROM song_files WHERE track_id IN (${list})`,
      )}),
        shown AS (SELECT plays.*, ${songFileSql(sql`plays.song_id`)} AS track_id FROM plays)
      SELECT tracks.id AS "id", tracks.title_sort AS "sortKey", shown.plays AS "countedPlays",
        shown.listened AS "listenedMs", shown.latest AS "latestPlayAt"
      FROM shown JOIN tracks ON tracks.id = shown.track_id
      ${list === undefined ? sql`` : sql`WHERE tracks.id IN (${list})`}`,
    );
  };
  // A file's song is one song, so each run's rows are its own files'.
  return trackIds === undefined ? read() : chunks(trackIds).flatMap(read);
};

/**
 * Counted plays within `window` per album and credited artist (a compilation gives one row per
 * artist on it, a collaboration one per artist it credits), in no order: each song's plays for
 * its own credit (`songCreditLinks`), its file's or the one it kept, while those are in the
 * Library (for its artists alone, no album, once its album left). A streamed song with no file
 * counts as Core resolves it instead (`playedEntityTotals`).
 */
export const creditedPlayTotals = (
  db: LibraryDatabase,
  window: StatsWindow,
): CreditedPlayTotals[] =>
  keptCreditedPlayTotals(db, window) ?? summedCreditedPlayTotals(db, window);

/** A row of `summedCreditedPlayTotals` as it reads it: [primary] is SQLite's 0 or 1. */
const creditedTotalsRow = (
  row: Omit<CreditedPlayTotals, "primary"> & { primary: number },
): CreditedPlayTotals => ({ ...row, primary: row.primary === 1 });

/**
 * After a `plays` statement (`songPlaysIn`): its songs with their own credit (`own`), and the
 * Library artists and album each credits (`links`: `song_id`, `album_id`, `artist_id`,
 * `primary`), as `songCreditLinks` reads them.
 */
const CREDITED_SONGS = sql`
  shown AS (
    SELECT plays.*, s.credit_source, s.album_key, ${songFileSql(sql`plays.song_id`)} AS track_id
    FROM plays JOIN songs AS s ON s.id = plays.song_id
  ),
  own AS (SELECT * FROM shown
    WHERE NOT ${resolvesCreditsSql(sql`shown.track_id`, sql`shown.credit_source`)}),
  links AS (
    SELECT own.song_id, tracks.album_id, ta.artist_id,
      ta.position = (SELECT min(position) FROM track_artists WHERE track_id = own.track_id)
        AS "primary"
    FROM own JOIN track_artists AS ta ON ta.track_id = own.track_id
    JOIN tracks ON tracks.id = own.track_id
    UNION ALL
    SELECT own.song_id, al.id, a.id,
      c.position = (SELECT min(p.position) FROM song_artists AS p
        JOIN artists AS pa ON pa.key = p.artist_key WHERE p.song_id = own.song_id)
    FROM own JOIN song_artists AS c ON c.song_id = own.song_id
    JOIN artists AS a ON a.key = c.artist_key
    LEFT JOIN albums AS al ON al.key = own.album_key
    WHERE own.track_id IS NULL
  )`;

/**
 * `creditedPlayTotals` summed from the plays: what the kept totals are checked against and read
 * while they settle; with [songs] (a statement of song ids), only theirs. A replayed read decodes its rows in steps (#1451).
 */
export const summedCreditedPlayTotals = (
  db: LibraryDatabase,
  window: StatsWindow,
  songs?: SQL,
): CreditedPlayTotals[] =>
  decodedRows(
    db,
    sql`WITH plays AS (${songPlaysIn(window, songs)}), ${CREDITED_SONGS}
      SELECT albums.id AS "albumId", albums.title_sort AS "albumSort",
        artists.id AS "artistId", artists.sort AS "artistSort", links."primary" AS "primary",
        sum(own.plays) AS "countedPlays", sum(own.listened) AS "listenedMs",
        max(own.latest) AS "latestPlayAt"
      FROM own JOIN links ON links.song_id = own.song_id
      LEFT JOIN albums ON albums.id = links.album_id
      JOIN artists ON artists.id = links.artist_id
      GROUP BY albums.id, artists.id, links."primary"`,
    creditedTotalsRow,
  );

/** A song's all-time listening (`song_totals`) as `songListening` reads it. */
interface ListenedSong {
  readonly songId: number;
  readonly countedPlays: number;
  readonly listenedMs: number;
  readonly countedListenedMs: number;
  readonly lastPlayedAt: number;
  readonly lastCountedAt: number | null;
}

/** The all-time listening of the songs [ids] (each with a play), by song id. */
const listenedSongs = (db: LibraryDatabase, ids: readonly number[]): Map<number, ListenedSong> =>
  new Map(
    chunks(ids).flatMap((some) =>
      db
        .all<ListenedSong>(
          sql`SELECT song_id AS "songId", counted_plays AS "countedPlays",
            listened_ms AS "listenedMs", counted_listened_ms AS "countedListenedMs",
            last_played_at AS "lastPlayedAt", last_counted_at AS "lastCountedAt"
          FROM song_totals WHERE song_id IN (SELECT value FROM json_each(${JSON.stringify(some)}))`,
        )
        .map((row) => [row.songId, row] as const),
    ),
  );

/**
 * A song's listening as Core's `listeningTotals` reads it: by its file's id while it has one
 * (`inLibrary`), else by its song id, negated so it meets no file's.
 */
const songListeningRow = (
  song: { readonly id: number; readonly track: number | null },
  artistIds: readonly number[],
  totals: ListenedSong,
): SongListening => ({
  trackId: song.track ?? -song.id,
  artistIds,
  inLibrary: song.track !== null,
  countedPlays: totals.countedPlays,
  listenedMs: totals.listenedMs,
  lastPlayedAt: totals.lastPlayedAt,
});

/**
 * Each played song's listening over all time, one row per song in no order: time listened over
 * every play, its counted plays, its latest play, and the Library artists its credit names (its
 * own, `songCreditLinks`). A streamed song with no file isn't a Library song's and is left out.
 */
export const songListening = (db: LibraryDatabase): SongListening[] => {
  const ids = db
    .all<{ songId: number }>(sql`SELECT song_id AS "songId" FROM song_totals`)
    .map((row) => row.songId);
  const sources = songSources(db, ids, false).filter(
    (song) => !resolvesCredits(song.track, song.source),
  );
  const artists = new Map<number, number[]>();
  for (const link of songCreditLinks(db, sources)) {
    const list = artists.get(link.songId) ?? [];
    list.push(link.artistId);
    artists.set(link.songId, list);
  }
  const totals = listenedSongs(
    db,
    sources.map((song) => song.id),
  );
  return sources.flatMap((song) => {
    const listened = totals.get(song.id);
    return listened === undefined
      ? []
      : [songListeningRow(song, artists.get(song.id) ?? [], listened)];
  });
};

/**
 * The songs in the library whose credit names [artistId], in no order: the
 * songs their plays count for, which the artist page's stats block counts its
 * songs listened among (Core's `artistStats`).
 */
export const songsCrediting = (db: LibraryDatabase, artistId: number): number[] => {
  const { trackArtists } = schema;
  return db
    .selectDistinct({ id: trackArtists.trackId })
    .from(trackArtists)
    .where(eq(trackArtists.artistId, artistId))
    .all()
    .map((row) => row.id);
};

/** What an artist page's stats block reads, beside the artist and the time (Core's `artistStats`). */
export type ArtistPlays = Pick<ArtistStatsInput, "songIds" | "listening" | "songPlays">;

/**
 * The listening of the songs whose own credit names [artistId], those with no file left
 * included: `songListening`'s rows for those songs, and the counted plays up to [now] of those
 * with a file. Reads those songs by their credit indexes and one total per song.
 */
const artistListening = (
  db: LibraryDatabase,
  artistId: number,
  now: number,
): Pick<ArtistPlays, "listening" | "songPlays"> => {
  const songs = [...creditedSongsOf(db, [artistId]).values()];
  const totals = listenedSongs(
    db,
    songs.map((song) => song.id),
  );
  const titles = new Map(
    chunks(songs.flatMap((song) => (song.track === null ? [] : [song.track]))).flatMap((some) =>
      db
        .all<{ id: number; titleSort: string }>(
          sql`SELECT id AS "id", title_sort AS "titleSort" FROM tracks
            WHERE id IN (SELECT value FROM json_each(${JSON.stringify(some)}))`,
        )
        .map((row) => [row.id, row.titleSort] as const),
    ),
  );
  const listening: SongListening[] = [];
  const songPlays: PlayTotals[] = [];
  const future: number[] = [];
  for (const song of songs) {
    const listened = totals.get(song.id);
    if (listened === undefined) continue;
    listening.push(songListeningRow(song, song.artistIds, listened));
    const titleSort = song.track === null ? undefined : titles.get(song.track);
    if (titleSort === undefined || listened.lastCountedAt === null || listened.countedPlays === 0)
      continue;
    // Only clock skew can put an all-time counted play beyond the ranking window.
    if (listened.lastCountedAt > now) future.push(song.track!);
    else
      songPlays.push({
        id: song.track!,
        sortKey: titleSort,
        countedPlays: listened.countedPlays,
        listenedMs: listened.countedListenedMs,
        latestPlayAt: listened.lastCountedAt,
      });
  }
  if (future.length > 0)
    for (const row of trackPlayTotals(db, { from: null, to: now }, future)) songPlays.push(row);
  return { listening, songPlays };
};

/**
 * The genre tags of Library songs and cached streamed answers by ranking id: the
 * genre each is filed under and, for a multi-value tag, every value (Core's
 * `recap` ranks their families).
 */
export const songGenres = (
  db: LibraryDatabase,
  ids: readonly (number | string)[],
  includeStreamed = true,
): RecapSongGenre[] => {
  const libraryIds = ids.filter((id): id is number => typeof id === "number");
  const streamedIds = ids.filter((id): id is string => typeof id === "string");
  return [
    ...(includeStreamed ? streamedSongGenres(db, streamedIds) : []),
    // One statement however many songs, its rows decoded once: a replayed read runs this whole
    // in every pass, and decodes the rows in steps between them (#1452).
    ...(libraryIds.length === 0
      ? []
      : decodedRows(
          db,
          sql`SELECT tracks.id, genres.name AS genre, tracks.genres FROM tracks
            LEFT JOIN genres ON genres.id = tracks.genre_id
            WHERE tracks.id IN (SELECT value FROM json_each(${JSON.stringify(libraryIds)}))`,
          songGenreRow,
        )),
  ];
};

/** A Library song's genre tags as `songGenres` reads them. */
const songGenreRow = (row: {
  readonly id: number;
  readonly genre: string | null;
  readonly genres: string | null;
}): RecapSongGenre => {
  const values = readStoredGenres(row.genres);
  return { id: row.id, genre: row.genre, genres: values.length === 0 ? null : values };
};

/**
 * When each of the Library artists [ids] had their first counted play ever, as their songs'
 * own credits count them (`songsCrediting`: those with no file left included), in no order; an
 * artist never played isn't listed (Core's `recap` tells the period's discoveries from these).
 * Reads only those artists' songs' first plays, through the plays' song index ([importsFirst]:
 * `firstPlaySql`).
 */
export const artistFirstPlays = (
  db: LibraryDatabase,
  ids: readonly number[],
  importsFirst = false,
): ArtistFirstPlay[] => {
  const songs = creditedSongsOf(db, ids);
  const firsts = new Map<number, number>();
  for (const some of chunks([...songs.keys()]))
    for (const row of db.all<{ songId: number; firstPlayAt: number | null }>(
      sql`SELECT value AS "songId", ${firstPlaySql(sql`value`, importsFirst)} AS "firstPlayAt"
        FROM json_each(${JSON.stringify(some)})`,
    )) {
      if (row.firstPlayAt === null) continue;
      for (const artist of songs.get(row.songId)!.artistIds) {
        const first = firsts.get(artist);
        if (first === undefined || row.firstPlayAt < first) firsts.set(artist, row.firstPlayAt);
      }
    }
  const wanted = new Set(ids);
  return [...firsts].flatMap(([id, firstPlayAt]) => (wanted.has(id) ? [{ id, firstPlayAt }] : []));
};

/**
 * A play the listening totals count (`listeningSums`): one of a song, which every play is once
 * linked (a pull's waits for its sync to link it).
 */
const libraryOrStreamed = sql`(play_events.song_id IS NOT NULL)`;

/** A quarter hour: every time zone's offset is a whole number of them. */
const QUARTER_HOUR_MS = 15 * 60_000;

/**
 * The whole history's counted listening, summed per quarter hour (each row
 * starts at its quarter hour), deleted and streamed songs included: what Core's
 * `availableRecaps` and `recap` read. A quarter hour never straddles a local
 * month or day, so the sums lose nothing a Recap needs, at a fraction of the rows.
 */
export const countedListening = (db: LibraryDatabase): CountedListening[] => {
  const { playEvents } = schema;
  const quarter = sql<number>`(${playEvents.startedAt} / ${QUARTER_HOUR_MS}) * ${QUARTER_HOUR_MS}`;
  return db
    .select({ startedAt: quarter, listenedMs: sql<number>`sum(${playEvents.listenedMs})` })
    .from(playEvents)
    .where(and(eq(playEvents.counted, true), eq(playEvents.removed, false), libraryOrStreamed))
    .groupBy(quarter)
    .all();
};

/** Bounded raw-event keyset; even an all-skipped page advances its cursor. */
export interface CountedListeningPage {
  readonly rows: readonly CountedListening[];
  readonly next: number | null;
}

export const countedListeningPage = (
  db: LibraryDatabase,
  after: number,
  window?: StatsWindow,
): CountedListeningPage => {
  // Availability follows insertion order. For a single Recap, seek the time
  // index instead. The id breaks ties, including imports with identical times.
  const range = window?.from != null;
  const scan = range
    ? sql`${after === 0 ? sql`started_at >= ${window.from}` : sql`(started_at, id) > (SELECT started_at, id FROM play_events WHERE id = ${after})`}
      AND started_at <= ${window.to}
      AND ${libraryOrStreamed} ORDER BY started_at, id`
    : sql`id > ${after} AND ${libraryOrStreamed} ORDER BY id`;
  const cursorId = range
    ? sql`(SELECT id FROM page ORDER BY started_at DESC, id DESC LIMIT 1)`
    : sql`max(id)`;
  // A removed play keeps its place in its page, so removing one moves no page's bounds.
  // Materialization bounds the aggregate itself: no grouped whole-history scan or OFFSET.
  const rows = db.all<{
    startedAt: number | null;
    listenedMs: number;
    next: number | null;
    size: number;
  }>(sql`
    WITH page AS MATERIALIZED (
      SELECT id, started_at, listened_ms, counted AND NOT removed AS counts FROM play_events
      WHERE ${scan} LIMIT 512
    )
    SELECT (started_at / ${QUARTER_HOUR_MS}) * ${QUARTER_HOUR_MS} AS "startedAt",
      sum(listened_ms) AS "listenedMs", NULL AS next, 0 AS size
    FROM page WHERE counts GROUP BY (started_at / ${QUARTER_HOUR_MS}) * ${QUARTER_HOUR_MS}
    UNION ALL SELECT NULL, 0, ${cursorId}, count(*) FROM page`);
  const cursor = rows.pop()!;
  return {
    rows: rows.map(({ startedAt, listenedMs }) => ({ startedAt: startedAt!, listenedMs })),
    next: cursor.size < 512 ? null : cursor.next,
  };
};

/**
 * What [artistId]'s page reads for its stats block, from that artist's songs
 * alone, however long the rest of the history: the songs in the library whose
 * credit names them (`songsCrediting`), those songs' listening over all time,
 * deleted songs included (`songListening`'s rows for them), and the counted
 * plays up to [now] of those still in the library that have one
 * (`trackPlayTotals`).
 */
export const artistPlays = (db: LibraryDatabase, artistId: number, now: number): ArtistPlays => {
  return { songIds: songsCrediting(db, artistId), ...artistListening(db, artistId, now) };
};
