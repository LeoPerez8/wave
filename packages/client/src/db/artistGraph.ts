/** Indexed graph-only projections. No favorites, downloads or SongRow payloads. */
import type { ArtistGraphCatalogEntry, ArtistGraphPlay, CatalogSong } from "@wave/core";
import { sql, type SQL } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { readPlaylistYtSong } from "@wave/core";
import { songFileSql } from "./songs.ts";
import { streamedTrack } from "./stats.ts";
import { selectYtArtistSimilar, type YtArtistSimilar } from "./ytArtists.ts";

export const GRAPH_PAGE_SIZE = 128;
export interface GraphPage<A, C> {
  readonly rows: readonly A[];
  readonly next: C | null;
}
export type GraphPlayCursor = readonly [number, number];

/**
 * The plays not removed after [after] in (started_at, id) order, at most a page: [columns] read from
 * `play_events pe` and what [joins] adds, each row with its id and start for the next cursor.
 * [whole] reads every play in one statement instead, in the same order (#1351).
 */
export const playEventsPage = <R extends { readonly id: number; readonly startedAt: number }>(
  db: LibraryDatabase,
  after: GraphPlayCursor,
  columns: SQL,
  joins: SQL,
  whole = false,
): GraphPage<R, GraphPlayCursor> => {
  const read = (where: SQL, limit: number) =>
    db.all<R>(sql`SELECT ${columns}
    FROM play_events pe INDEXED BY play_events_started_at_idx ${joins}
    WHERE NOT pe.removed AND ${where} ORDER BY pe.started_at, pe.id LIMIT ${limit}`);
  if (whole) return { rows: read(sql`1`, -1), next: null };
  // A row-value predicate only seeks started_at in SQLite, rescanning equal-time prefixes.
  // Equality on the first key makes the implicit rowid a real second seek key.
  const rows = read(sql`pe.started_at = ${after[0]} AND pe.id > ${after[1]}`, GRAPH_PAGE_SIZE);
  if (rows.length < GRAPH_PAGE_SIZE)
    rows.push(...read(sql`pe.started_at > ${after[0]}`, GRAPH_PAGE_SIZE - rows.length));
  const last = rows.at(-1);
  return { rows, next: last === undefined ? null : [last.startedAt, last.id] };
};

/**
 * A play as the graph reads it. A streamed play whose song the Library doesn't
 * have names its artists as its song credits them, still to split with the
 * Library's credits (`streamed`); one the Library has now (`streamedTrack`)
 * names that song's artists, as a Library play does.
 */
export type GraphPlay = ArtistGraphPlay & { readonly streamed?: boolean };

export const graphPlayPage = (
  db: LibraryDatabase,
  after: GraphPlayCursor,
  whole = false,
): GraphPage<GraphPlay, GraphPlayCursor> => {
  const { rows, next } = playEventsPage<{
    id: number;
    startedAt: number;
    listenedMs: number;
    endReason: ArtistGraphPlay["endReason"];
    artists: string | null;
    streamed: number;
  }>(
    db,
    after,
    sql`pe.id, pe.started_at AS startedAt, pe.listened_ms AS listenedMs, pe.end_reason AS endReason,
      CASE WHEN t.id IS NOT NULL AND a.id IS NOT NULL AND al.id IS NOT NULL THEN (
        SELECT json_group_array(name) FROM (
          SELECT ar.name FROM track_artists ta JOIN artists ar ON ar.id = ta.artist_id
          WHERE ta.track_id = t.id ORDER BY ta.position
        )
      ) WHEN t.id IS NULL AND pe.video_id IS NOT NULL THEN coalesce(
        CASE WHEN json_valid(pe.streamed_song) AND json_type(pe.streamed_song, '$.artists') = 'array'
          THEN json_extract(pe.streamed_song, '$.artists') END,
        CASE WHEN json_valid(pe.snapshot) AND json_type(pe.snapshot, '$.artist') = 'text'
          AND json_extract(pe.snapshot, '$.artist') <> ''
          THEN json_array(json_extract(pe.snapshot, '$.artist')) END
      ) END AS artists,
      t.id IS NULL AS streamed`,
    sql`LEFT JOIN tracks t ON t.id = coalesce(${songFileSql(sql`pe.song_id`)}, pe.track_id,
        CASE WHEN pe.video_id IS NOT NULL THEN
        ${streamedTrack(sql`pe.video_id`, sql`pe.recording_key`)} END)
      LEFT JOIN artists a ON a.id = t.artist_id
      LEFT JOIN albums al ON al.id = t.album_id`,
    whole,
  );
  return {
    rows: rows.flatMap((row) => {
      if (row.artists === null) return [];
      const artists = (JSON.parse(row.artists) as unknown[]).filter(
        (name): name is string => typeof name === "string",
      );
      return [
        {
          startedAt: row.startedAt,
          listenedMs: row.listenedMs,
          endReason: row.endReason,
          artists,
          streamed: row.streamed === 1,
        },
      ];
    }),
    next,
  };
};

/** Every play as the graph reads it, in one statement (Home's mix build, #1351). */
export const graphPlays = (db: LibraryDatabase): readonly GraphPlay[] =>
  graphPlayPage(db, [-Number.MAX_VALUE, 0], true).rows;

/** A page's limit for a page reader; null reads past the cursor to the end, as one page. */
const pageLimit = (limit: number | null): SQL => (limit === null ? sql`` : sql`LIMIT ${limit}`);

export const mixCatalogPage = (
  db: LibraryDatabase,
  after: number,
  limit: number | null = GRAPH_PAGE_SIZE,
): GraphPage<CatalogSong & { readonly videoId: string }, number> => {
  // Rowid preserves the original unordered table scan's insertion order.
  const rows = db.all<{
    cursor: number;
    videoId: string;
    song: string;
    firstSeenAt: number;
    lastSeenAt: number;
  }>(sql`
    SELECT rowid AS cursor, video_id AS videoId, song, first_seen_at AS firstSeenAt, last_seen_at AS lastSeenAt
    FROM candidate_songs WHERE rowid > ${after} ORDER BY rowid ${pageLimit(limit)}`);
  const result: (CatalogSong & { readonly videoId: string })[] = [];
  for (const row of rows) {
    const song = readPlaylistYtSong(row.song);
    if (song === null) continue;
    result.push({
      song,
      videoId: row.videoId,
      firstSeenAt: row.firstSeenAt,
      lastSeenAt: row.lastSeenAt,
      radios: [],
    });
  }
  return { rows: result, next: limit === null ? null : (rows.at(-1)?.cursor ?? null) };
};
/** The whole candidate catalog as one page of `mixCatalogPage` (Home's mix build, #1351). */
export const mixCatalog = (db: LibraryDatabase) => mixCatalogPage(db, 0, null);

export const graphSimilarPage = (
  db: LibraryDatabase,
  after: string | null,
): GraphPage<YtArtistSimilar, string> => selectYtArtistSimilar(db, after, GRAPH_PAGE_SIZE);

export const graphRadioPage = (
  db: LibraryDatabase,
  after: number,
  limit: number | null = GRAPH_PAGE_SIZE,
): GraphPage<CatalogSong["radios"][number] & { readonly videoId: string }, number> => {
  const rows = db.all<{
    cursor: number;
    videoId: string;
    seed: string;
    seedName: string;
    lastSeenAt: number;
  }>(sql`
    SELECT rowid AS cursor, video_id AS videoId, seed_key AS seed, seed_name AS seedName, last_seen_at AS lastSeenAt
    FROM candidate_radios WHERE rowid > ${after} ORDER BY rowid ${pageLimit(limit)}`);
  return { rows, next: limit === null ? null : (rows.at(-1)?.cursor ?? null) };
};
/** Every candidate radio as one page of `graphRadioPage` (Home's mix build, #1351). */
export const graphRadios = (db: LibraryDatabase) => graphRadioPage(db, 0, null);

/** Validate the historical song format in SQL, returning only artist names and the radio lookup id. */
export const graphCatalogPage = (
  db: LibraryDatabase,
  after: number,
): GraphPage<ArtistGraphCatalogEntry & { readonly videoId: string }, number> => {
  const rows = db.all<{ cursor: number; videoId: string; artists: string | null }>(sql`
    SELECT rowid AS cursor,
      video_id AS videoId,
      CASE WHEN json_valid(song) THEN CASE WHEN
        json_type(song) = 'object' AND json_type(song, '$.videoId') = 'text' AND json_extract(song, '$.videoId') <> ''
        AND json_type(song, '$.title') = 'text' AND json_type(song, '$.artists') = 'array'
        AND NOT EXISTS(SELECT 1 FROM json_each(song, '$.artists') WHERE type <> 'text')
        AND json_type(song, '$.album') IN ('text','null')
        AND json_type(song, '$.artworkUrl') IN ('text','null')
        AND json_type(song, '$.durationMs') IN ('integer','real','null')
      THEN json_extract(song, '$.artists') END END AS artists
    FROM candidate_songs WHERE rowid > ${after} ORDER BY rowid LIMIT ${GRAPH_PAGE_SIZE}`);
  return {
    rows: rows.flatMap((row) =>
      row.artists === null
        ? []
        : [
            {
              videoId: row.videoId,
              song: { artists: JSON.parse(row.artists) as string[] },
              radios: [],
            },
          ],
    ),
    next: rows.at(-1)?.cursor ?? null,
  };
};

/**
 * What the kept graph checks the plays it took in against (#1587): their count and
 * the sums of what a later write can change in one (how long it was listened to,
 * how it ended, the song it's attached to). Plays only add to the history, so a
 * change here means one was removed, edited, attached or written back in time.
 */
export type GraphPlaysSeal = string;

/** A play as the kept graph reads it: its song (by id) instead of its song's artists. */
export interface GraphPlayRow extends Pick<GraphPlay, "startedAt" | "listenedMs" | "endReason"> {
  readonly id: number;
  /** Its Library song, with its artists in `GraphPlaysAfter.artists`; null for a streamed play. */
  readonly trackId: number | null;
  /** A streamed play's artists as its song credits them, as JSON; null when it names none. */
  readonly streamedArtists: string | null;
}

/** The plays after a cursor, as the kept graph takes them in (`graphPlaysAfter`). */
export interface GraphPlaysAfter {
  /** The plays after the cursor, in (started_at, id) order: Library ones, and streamed ones naming artists. */
  readonly rows: readonly GraphPlayRow[];
  /** How many of [rows] come before the first play still going on: the rest can still change. */
  readonly settled: number;
  /** The artists of each Library song [rows] played, in credit order. */
  readonly artists: ReadonlyMap<number, readonly string[]>;
  /** The cursor after the last settled play (the one given when none is). */
  readonly next: GraphPlayCursor;
  /** The seal of the plays up to the cursor, as they are now. */
  readonly sealBefore: GraphPlaysSeal;
  /** The seal of the plays up to the last settled one of [rows] (the cursor when none is). */
  readonly sealAfter: GraphPlaysSeal;
}

/** The seal's sums over the plays not removed [where] picks. */
const sealSums = (db: LibraryDatabase, where: SQL): number[] => {
  const [row] = db.all<Record<string, number | null>>(sql`SELECT count(*) AS n,
      total(listened_ms) AS listened, total(coalesce(track_id, 0)) AS tracks,
      total(video_id IS NOT NULL) AS videos, total(length(end_reason)) AS reasons,
      total(length(recording_key)) AS keys
    FROM play_events INDEXED BY play_events_started_at_idx WHERE NOT removed AND ${where}`);
  return [row?.n, row?.listened, row?.tracks, row?.videos, row?.reasons, row?.keys].map(
    (value) => value ?? 0,
  );
};
const upTo = ([at, id]: GraphPlayCursor, from = sql`play_events`): SQL =>
  sql`(${from}.started_at < ${at} OR (${from}.started_at = ${at} AND ${from}.id <= ${id}))`;
/** The plays after [after], as an index seek on their start. */
const pastIt = ([at, id]: GraphPlayCursor, from = sql`play_events`): SQL =>
  sql`${from}.started_at >= ${at} AND NOT (${from}.started_at = ${at} AND ${from}.id <= ${id})`;

/**
 * The plays after [after] in (started_at, id) order, each with its song's id, and
 * each played Library song's artists once, all in one read (one snapshot): the
 * kept graph's plays (#1587). A play the graph doesn't read (no Library song with
 * an artist and an album, nor a streamed song naming artists) is left out.
 */
export const graphPlaysAfter = (db: LibraryDatabase, after: GraphPlayCursor): GraphPlaysAfter => {
  const [ongoing] = db.all<{ startedAt: number; id: number }>(sql`SELECT started_at AS startedAt, id
    FROM play_events WHERE ongoing = 1 ORDER BY started_at, id LIMIT 1`);
  const rows = db.all<{
    id: number;
    startedAt: number;
    listenedMs: number;
    endReason: GraphPlay["endReason"];
    trackId: number | null;
    streamedArtists: string | null;
  }>(sql`SELECT pe.id, pe.started_at AS startedAt, pe.listened_ms AS listenedMs,
      pe.end_reason AS endReason,
      CASE WHEN t.id IS NOT NULL AND a.id IS NOT NULL AND al.id IS NOT NULL THEN t.id END AS trackId,
      CASE WHEN t.id IS NULL AND pe.video_id IS NOT NULL THEN coalesce(
        CASE WHEN json_valid(pe.streamed_song) AND json_type(pe.streamed_song, '$.artists') = 'array'
          THEN json_extract(pe.streamed_song, '$.artists') END,
        CASE WHEN json_valid(pe.snapshot) AND json_type(pe.snapshot, '$.artist') = 'text'
          AND json_extract(pe.snapshot, '$.artist') <> ''
          THEN json_array(json_extract(pe.snapshot, '$.artist')) END
      ) END AS streamedArtists
    FROM play_events pe INDEXED BY play_events_started_at_idx
      LEFT JOIN tracks t ON t.id = coalesce(${songFileSql(sql`pe.song_id`)}, pe.track_id,
        CASE WHEN pe.video_id IS NOT NULL THEN
        ${streamedTrack(sql`pe.video_id`, sql`pe.recording_key`)} END)
      LEFT JOIN artists a ON a.id = t.artist_id
      LEFT JOIN albums al ON al.id = t.album_id
    WHERE NOT pe.removed AND ${pastIt(after, sql`pe`)}
    ORDER BY pe.started_at, pe.id`);
  const settledUntil =
    ongoing === undefined
      ? rows.length
      : rows.findIndex(
          (row) =>
            row.startedAt > ongoing.startedAt ||
            (row.startedAt === ongoing.startedAt && row.id >= ongoing.id),
        );
  const settled = settledUntil === -1 ? rows.length : settledUntil;
  const lastSettled = rows[settled - 1];
  const next: GraphPlayCursor =
    lastSettled === undefined ? after : [lastSettled.startedAt, lastSettled.id];
  // The plays up to [after] are summed whole; those taken in now only over their own range.
  const before = sealSums(db, upTo(after));
  const added = sealSums(db, sql`${pastIt(after)} AND ${upTo(next)}`);
  const played = [...new Set(rows.flatMap((row) => (row.trackId === null ? [] : [row.trackId])))];
  const artists = new Map<number, string[]>();
  for (const id of played) artists.set(id, []);
  if (played.length > 0)
    for (const row of db.all<{
      trackId: number;
      name: string;
    }>(sql`SELECT ta.track_id AS trackId, ar.name
        FROM track_artists ta JOIN artists ar ON ar.id = ta.artist_id
        WHERE ta.track_id IN (SELECT value FROM json_each(${JSON.stringify(played)}))
        ORDER BY ta.track_id, ta.position`))
      artists.get(row.trackId)!.push(row.name);
  return {
    rows: rows.filter((row) => row.trackId !== null || row.streamedArtists !== null),
    settled: rows
      .slice(0, settled)
      .filter((row) => row.trackId !== null || row.streamedArtists !== null).length,
    artists,
    next,
    sealBefore: before.join(","),
    sealAfter: before.map((sum, i) => sum + added[i]!).join(","),
  };
};

/**
 * The catalog songs [videoIds] with their radios, as `mixCatalog` and `graphRadios`
 * read them (rowid order, songs that can't be read left out), in one read: what a
 * kept catalog reads again after a write (#1587).
 */
export const mixCatalogOf = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): (CatalogSong & { readonly videoId: string })[] => {
  if (videoIds.length === 0) return [];
  const ids = JSON.stringify(videoIds);
  const songs = db.all<{ videoId: string; song: string; firstSeenAt: number; lastSeenAt: number }>(
    sql`SELECT video_id AS videoId, song, first_seen_at AS firstSeenAt, last_seen_at AS lastSeenAt
      FROM candidate_songs WHERE video_id IN (SELECT value FROM json_each(${ids})) ORDER BY rowid`,
  );
  const radios = new Map<string, CatalogSong["radios"][number][]>();
  for (const row of db.all<{ videoId: string; seed: string; seedName: string; lastSeenAt: number }>(
    sql`SELECT video_id AS videoId, seed_key AS seed, seed_name AS seedName, last_seen_at AS lastSeenAt
      FROM candidate_radios WHERE video_id IN (SELECT value FROM json_each(${ids})) ORDER BY rowid`,
  )) {
    const of = radios.get(row.videoId) ?? [];
    of.push({ seed: row.seed, seedName: row.seedName, lastSeenAt: row.lastSeenAt });
    radios.set(row.videoId, of);
  }
  return songs.flatMap((row) => {
    const song = readPlaylistYtSong(row.song);
    if (song === null) return [];
    return [
      {
        song,
        videoId: row.videoId,
        firstSeenAt: row.firstSeenAt,
        lastSeenAt: row.lastSeenAt,
        radios: radios.get(row.videoId) ?? [],
      },
    ];
  });
};
