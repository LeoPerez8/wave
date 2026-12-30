import {
  createFindMatcher,
  hasFindQuery,
  historyMonthsBetween,
  startingAt,
  UNKNOWN_SONG_TITLE,
  type ListeningHistoryCursor,
  type ListeningHistoryPageOf,
  type PlaySnapshot,
  type YtAlbumSong,
} from "@wave/core";
import { and, asc, eq, inArray, min, sql, type SQL } from "drizzle-orm";

import type { SongRow } from "../types.ts";
import type { LibraryDatabase } from "./database.ts";
import { chunks } from "./chunks.ts";
import { decodedValues } from "./offThreadReads.ts";
import { playEvents, tracks } from "./schema.ts";
import { hasFile, trackQuery } from "./tracks.ts";

export interface ListeningHistoryRow {
  readonly id: number;
  readonly startedAt: number;
  readonly listenedMs: number;
  readonly snapshot: PlaySnapshot;
  readonly videoId: string | null;
  readonly recordingKey: string | null;
  readonly streamedSong: YtAlbumSong | null;
  /** Current Library metadata for playback/menu actions; null for a removed song. */
  readonly song: SongRow | null;
  /** The song the play points at (#2468), which a removed song with no video is searched as. */
  readonly songId: number | null;
  /** The song's length as it played; null when unknown. */
  readonly durationMs: number | null;
}

export { startingAt, type ListeningHistoryCursor };
export type ListeningHistoryPage = ListeningHistoryPageOf<ListeningHistoryRow>;

const UNKNOWN: PlaySnapshot = {
  title: UNKNOWN_SONG_TITLE,
  artist: "",
  album: null,
  artworkPath: null,
  thumbPath: null,
};

const PAGE = 50;

/** Counted plays not removed in [order] by start, past [where]: the rows history shows. */
const readPlays = (
  db: LibraryDatabase,
  where: SQL | undefined,
  order: "newest" | "oldest",
  limit: number,
  byId = false,
) => {
  const by = order === "newest" ? sql`DESC` : sql`ASC`;
  // The Home index includes skips. Walk only counted plays on history pages,
  // leaving plays read by id to their primary key.
  const index = byId ? sql.empty() : sql`INDEXED BY play_events_history_idx`;
  return decodedValues(
    db,
    sql`
    SELECT id, track_id, video_id, recording_key, streamed_song, started_at, snapshot, song_id, duration_ms, listened_ms
    FROM play_events ${index}
    WHERE counted = 1 AND imported_from IS NULL AND NOT removed ${where ? sql`AND ${where}` : sql.empty()}
    ORDER BY started_at ${by}, id ${by} LIMIT ${limit}`,
    historyPlay,
  );
};

const historyPlay = (row: readonly unknown[]) => ({
  id: row[0] as number,
  trackId: row[1] as number | null,
  videoId: row[2] as string | null,
  recordingKey: row[3] as string | null,
  streamedSong:
    row[4] === null
      ? null
      : (playEvents.streamedSong.mapFromDriverValue(row[4] as string) as YtAlbumSong),
  startedAt: row[5] as number,
  snapshot:
    row[6] === null
      ? null
      : (playEvents.snapshot.mapFromDriverValue(row[6] as string) as PlaySnapshot),
  songId: row[7] as number | null,
  durationMs: row[8] as number | null,
  listenedMs: row[9] as number,
});

type Play = ReturnType<typeof readPlays>[number];

const olderThan = (cursor: ListeningHistoryCursor) =>
  sql`(${playEvents.startedAt}, ${playEvents.id}) < (${cursor.startedAt}, ${cursor.id})`;
const newerThan = (cursor: ListeningHistoryCursor) =>
  sql`(${playEvents.startedAt}, ${playEvents.id}) > (${cursor.startedAt}, ${cursor.id})`;
const cursorOf = ({ id, startedAt }: Play): ListeningHistoryCursor => ({ id, startedAt });

/** The latest visible history entry, without loading the other 49 rows of a page. */
export const latestListeningHistory = (db: LibraryDatabase): ListeningHistoryRow | null =>
  hydrate(db, readPlays(db, undefined, "newest", 1))[0] ?? null;

/** The last query's row test: one function per query, so a replayed read tests each play once. */
let finding: { query: string; decode: (row: readonly unknown[]) => FoundPlay } | undefined;
interface FoundPlay {
  readonly id: number;
  readonly startedAt: number;
  readonly found: boolean;
}
const findingPlays = (query: string) => {
  if (finding?.query === query) return finding.decode;
  const finds = createFindMatcher(query)!;
  const decode = (row: readonly unknown[]): FoundPlay => ({
    id: row[0] as number,
    startedAt: row[1] as number,
    found: finds(row[2] === null ? UNKNOWN : (JSON.parse(row[2] as string) as PlaySnapshot)),
  });
  finding = { query, decode };
  return decode;
};

/** Reads only what the query looks at, in pages that grow, then the plays it shows. */
const matchingPlays = (
  db: LibraryDatabase,
  before: ListeningHistoryCursor | undefined,
  query: string,
) => {
  const decode = findingPlays(query);
  const ids: number[] = [];
  let cursor = before;
  for (let limit = PAGE + 1; ; limit = Math.min(limit * 8, 8192)) {
    const rows = decodedValues(
      db,
      sql`
    SELECT id, started_at, snapshot
    FROM play_events INDEXED BY play_events_history_idx
    WHERE counted = 1 AND imported_from IS NULL AND NOT removed ${cursor ? sql`AND ${olderThan(cursor)}` : sql.empty()}
    ORDER BY started_at DESC, id DESC LIMIT ${limit}`,
      decode,
    );
    for (const row of rows) if (row.found && ids.length <= PAGE) ids.push(row.id);
    if (ids.length > PAGE || rows.length < limit) break;
    cursor = rows.at(-1)!;
  }
  return ids.length === 0
    ? []
    : readPlays(db, inArray(playEvents.id, ids), "newest", PAGE + 1, true);
};

/** Counted plays, including streamed and removed songs and a current play once counted. */
export const listeningHistory = (
  db: LibraryDatabase,
  before?: ListeningHistoryCursor,
  query = "",
): ListeningHistoryPage => {
  const plays = hasFindQuery(query)
    ? matchingPlays(db, before, query)
    : readPlays(db, before === undefined ? undefined : olderThan(before), "newest", PAGE + 1);
  const shown = plays.slice(0, PAGE);
  const last = shown.at(-1);
  return {
    next: plays.length > PAGE && last !== undefined ? cursorOf(last) : null,
    newer: null,
    rows: hydrate(db, shown),
  };
};

/** The 50 plays just newer than [after], newest first, as a page opened at a moment reads upward. */
export const newerListeningHistory = (
  db: LibraryDatabase,
  after: ListeningHistoryCursor,
): ListeningHistoryPage => {
  const plays = readPlays(db, newerThan(after), "oldest", PAGE + 1);
  const shown = plays.slice(0, PAGE).reverse();
  const newest = shown[0];
  return {
    next: startingAt(after),
    newer: plays.length > PAGE && newest !== undefined ? cursorOf(newest) : null,
    rows: hydrate(db, shown),
  };
};

/** The plays [ids] history lists, newest first: those an Undo brought back, read alone. */
export const listeningHistoryPlays = (
  db: LibraryDatabase,
  ids: readonly number[],
): ListeningHistoryRow[] =>
  chunks(ids).flatMap((some) =>
    hydrate(db, readPlays(db, inArray(playEvents.id, some), "newest", some.length, true)),
  );

/**
 * The plays around [playId], newest first: 25 newer than it, then it and 24
 * older, fewer newer near the newest play. A play history doesn't show
 * (uncounted, imported, removed, gone) opens the newest page instead.
 */
export const listeningHistoryAround = (
  db: LibraryDatabase,
  playId: number,
): ListeningHistoryPage => {
  const target = readPlays(db, eq(playEvents.id, playId), "newest", 1, true)[0];
  if (target === undefined) return listeningHistory(db);
  const half = PAGE / 2;
  const newer = readPlays(db, newerThan(target), "oldest", half + 1);
  const older = readPlays(db, olderThan(target), "newest", PAGE - Math.min(newer.length, half));
  const above = newer.slice(0, half).reverse();
  const shown = [...above, target, ...older.slice(0, PAGE - 1 - above.length)];
  const newest = shown[0]!;
  const oldest = shown.at(-1)!;
  return {
    next: older.length > shown.length - 1 - above.length ? cursorOf(oldest) : null,
    newer: newer.length > half ? cursorOf(newest) : null,
    rows: hydrate(db, shown),
  };
};

/** A month with plays in Listening History: when it starts here, and its latest play. */
export interface ListeningHistoryMonth {
  readonly start: number;
  readonly latestPlayId: number;
}

/** The plays Listening History lists, by its index; a statement adds its own conditions. */
export const LISTED_PLAYS = sql`play_events INDEXED BY play_events_history_idx
  WHERE counted = 1 AND imported_from IS NULL AND NOT removed`;

/**
 * The months with plays history lists, newest first, by the phone's local calendar. It reads the
 * newest and the oldest play, then each month's latest one, all by the history's index: the cost
 * follows the months, not the plays.
 */
export const listeningHistoryMonths = (db: LibraryDatabase): readonly ListeningHistoryMonth[] => {
  const [ends] = decodedValues(
    db,
    sql`SELECT (SELECT started_at FROM ${LISTED_PLAYS} ORDER BY started_at ASC, id ASC LIMIT 1),
      (SELECT started_at FROM ${LISTED_PLAYS} ORDER BY started_at DESC, id DESC LIMIT 1)`,
    (row) => ({ oldest: row[0] as number | null, newest: row[1] as number | null }),
  );
  if (ends === undefined || ends.oldest === null || ends.newest === null) return [];
  const months = historyMonthsBetween(ends.oldest, ends.newest);
  return decodedValues(
    db,
    sql`SELECT value ->> 'start', (SELECT id FROM ${LISTED_PLAYS}
        AND started_at >= value ->> 'start' AND started_at < value ->> 'end'
        ORDER BY started_at DESC, id DESC LIMIT 1)
      FROM json_each(${JSON.stringify(months)})`,
    (row) => ({ start: row[0] as number, latestPlayId: row[1] as number | null }),
  )
    .flatMap(({ start, latestPlayId }) => (latestPlayId === null ? [] : [{ start, latestPlayId }]))
    .sort((a, b) => b.start - a.start);
};

/** [shown] plays with the Library songs they replay now, read in one query for the page. */
const hydrate = (db: LibraryDatabase, shown: readonly Play[]): ListeningHistoryRow[] => {
  const videoIds = [
    ...new Set(shown.flatMap(({ videoId }) => (videoId === null ? [] : [videoId]))),
  ];
  const downloaded =
    videoIds.length === 0
      ? []
      : db
          .select({ id: min(tracks.id), videoId: tracks.videoId })
          .from(tracks)
          .where(and(inArray(tracks.videoId, videoIds), hasFile))
          .groupBy(tracks.videoId)
          .all();
  const downloadedByVideo = new Map(downloaded.map(({ id, videoId }) => [videoId, id]));
  const recordingKeys = shown.flatMap((play) =>
    play.trackId === null && play.recordingKey !== null ? [play.recordingKey] : [],
  );
  const recordings =
    recordingKeys.length === 0
      ? []
      : db
          .select({ id: tracks.id, key: tracks.recordingKey })
          .from(tracks)
          .where(and(inArray(tracks.recordingKey, recordingKeys), hasFile))
          .orderBy(asc(tracks.id))
          .all();
  const byKey = new Map<string | null, number>();
  for (const { id, key } of recordings) if (!byKey.has(key)) byKey.set(key, id);
  const songs =
    shown.length === 0
      ? []
      : trackQuery(db)
          .where(
            inArray(tracks.id, [
              ...shown.flatMap(({ trackId }) => (trackId === null ? [] : [trackId])),
              ...downloaded.flatMap(({ id }) => (id === null ? [] : [id])),
              ...byKey.values(),
            ]),
          )
          .all();
  const byId = new Map(songs.map((song) => [song.id, song]));
  return shown.map((play) => ({
    id: play.id,
    startedAt: play.startedAt,
    snapshot: play.snapshot ?? UNKNOWN,
    videoId: play.videoId,
    recordingKey: play.recordingKey,
    streamedSong: play.streamedSong,
    songId: play.songId,
    durationMs: play.durationMs,
    listenedMs: play.listenedMs,
    song:
      byId.get(
        play.trackId ?? downloadedByVideo.get(play.videoId) ?? byKey.get(play.recordingKey) ?? -1,
      ) ?? null,
  }));
};
