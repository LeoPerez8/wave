/** Bounded, historical taste inputs. Raw cursors advance even when no row decodes. */
import { favoriteWithoutFileVideo, ytTrackId, type TasteHistory } from "@wave/core";
import { sql } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";
import { selectFavoritesWithoutFile } from "./favoritesWithoutFile.ts";
import { songFileSql } from "./songs.ts";
import { streamedTrack } from "./stats.ts";
import {
  GRAPH_PAGE_SIZE,
  playEventsPage,
  type GraphPage,
  type GraphPlayCursor,
} from "./artistGraph.ts";

/**
 * The Library song a play of `play_events pe` is in the taste profile's eyes, or null: its
 * song's file while it has one (#2471: a song deleted and downloaded again, or streamed and
 * downloaded, is one song), else none (one gone has no artist or genre left to weigh). A play
 * no song has linked yet goes by its own file, or the Library song its stream is now
 * (`streamedTrack`). A streamed play without one is its video's.
 */
export const tasteSong = sql`CASE WHEN pe.song_id IS NOT NULL THEN ${songFileSql(sql`pe.song_id`)}
  WHEN pe.track_id IS NOT NULL
  THEN (SELECT tracks.id FROM tracks WHERE tracks.id = pe.track_id)
  ELSE ${streamedTrack(sql`pe.video_id`, sql`pe.recording_key`)} END`;

/**
 * A taste read's play row with the context it played from, when it has one,
 * as Core's taste history takes it: the owner's taste leaves out a play of
 * someone else's orbit or a Jam, played again from Recently played too
 * (`tasteLeavesOut` reads the mix a replay's id names).
 */
export const withContext = <
  P extends { readonly contextKind: string | null; readonly contextId: string | null },
>({
  contextKind,
  contextId,
  ...play
}: P): Omit<P, "contextKind" | "contextId"> & {
  readonly context?: { readonly kind: string; readonly id: string | null };
} => (contextKind === null ? play : { ...play, context: { kind: contextKind, id: contextId } });

export const tastePlaysPage = (
  db: LibraryDatabase,
  after: GraphPlayCursor,
): GraphPage<TasteHistory["plays"][number], GraphPlayCursor> => {
  const { rows, next } = playEventsPage<{
    id: number;
    song: number | null;
    videoId: string | null;
    startedAt: number;
    listenedMs: number;
    endReason: TasteHistory["plays"][number]["endReason"];
    contextKind: string | null;
    contextId: string | null;
  }>(
    db,
    after,
    sql`pe.id, ${tasteSong} AS song, pe.video_id AS videoId,
      pe.started_at AS startedAt, pe.listened_ms AS listenedMs, pe.end_reason AS endReason,
      pe.context_type AS contextKind, pe.context_id AS contextId`,
    sql``,
  );
  return {
    rows: rows
      .map(withContext)
      .flatMap(({ song, videoId, id: _id, ...play }) =>
        song !== null
          ? [{ ...play, trackId: String(song) }]
          : videoId !== null
            ? [{ ...play, trackId: ytTrackId(videoId) }]
            : [],
      ),
    next,
  };
};

export const tasteFavoritesPage = (
  db: LibraryDatabase,
  after: number,
): GraphPage<TasteHistory["favorites"][number], number> => {
  // A page of songs' stars, by song, and each live one's Library files (`stars.ts`).
  const stars = db.all<{ songId: number; starredAt: number; deleted: number }>(sql`
    SELECT song_id AS songId, added_at AS starredAt, deleted
    FROM song_stars WHERE song_id > ${after} ORDER BY song_id LIMIT ${GRAPH_PAGE_SIZE}`);
  const live = stars.filter((star) => star.deleted === 0);
  const files =
    live.length === 0
      ? []
      : db.all<{ songId: number; trackId: number }>(sql`
          SELECT f.song_id AS songId, f.track_id AS trackId FROM song_files AS f
          JOIN tracks AS t ON t.id = f.track_id
          WHERE f.song_id IN (SELECT value FROM json_each(${JSON.stringify(live.map((star) => star.songId))}))
          ORDER BY f.track_id`);
  const starredAt = new Map(live.map((star) => [star.songId, star.starredAt]));
  return {
    rows: files.map(({ songId, trackId }) => ({
      trackId: String(trackId),
      starredAt: starredAt.get(songId) ?? 0,
    })),
    next: stars.at(-1)?.songId ?? null,
  };
};

/** A starred song without a file as the taste profile weighs it: a star, with the artists its song credits. */
export interface TasteFavoriteWithoutFile {
  readonly trackId: string;
  readonly starredAt: number;
  readonly artists: readonly string[];
}

/**
 * The starred songs without a file, each by its queue id (its video's, or its own id for an
 * unsearched song), with when it was starred and its song's artists: the Library has no
 * file to tell them. At most the account's favorites, so one read.
 */
export const tasteFavoritesWithoutFile = (db: LibraryDatabase): TasteFavoriteWithoutFile[] =>
  selectFavoritesWithoutFile(db).map((favorite) => {
    const videoId = favoriteWithoutFileVideo(favorite);
    return {
      trackId: videoId === null ? favorite.id : ytTrackId(videoId),
      starredAt: favorite.addedAt,
      artists: favorite.song.song.artists,
    };
  });

export const tasteDownloadsPage = (
  db: LibraryDatabase,
  after: number,
): GraphPage<TasteHistory["downloads"][number], number> => {
  const rows = db.all<{ id: number; downloadedAt: number | null }>(sql`
    SELECT id, CASE WHEN video_id IS NOT NULL AND path IS NOT NULL THEN min(added_at, modified_at) END AS downloadedAt
    FROM tracks WHERE id > ${after} ORDER BY id LIMIT ${GRAPH_PAGE_SIZE}`);
  return {
    rows: rows.flatMap(({ id, downloadedAt }) =>
      downloadedAt === null ? [] : [{ trackId: String(id), downloadedAt }],
    ),
    next: rows.at(-1)?.id ?? null,
  };
};

/**
 * A play neither played through nor skipped says nothing to the taste, whatever its listened
 * time (Core's `tastePlaySignal`; pinned by tasteSnapshot.test.ts): an unfinished play's.
 */
const SAYS_NOTHING = (row: "OLD" | "NEW") => `${row}.end_reason NOT IN ('completed', 'skipped')`;

/**
 * What moves the taste revision: a write to what the taste pages and the songs page read
 * (songs, their credits, artists, albums, genres and the ones beside a tag, plays, stars, dislikes). Playback's own saves (the
 * position, the queue, an unfinished play's progress) and sync's pushed flags don't, so a
 * derivation that walks pages on free turns isn't restarted by music playing.
 */
const TASTE_WRITES: readonly string[] = [
  // A file joining or leaving a song moves its plays and its star to another Track.
  ...["tracks", "track_artists", "genres", "song_files"].flatMap((table) =>
    ["INSERT", "UPDATE", "DELETE"].map((write) => `${write} ON ${table}`),
  ),
  // The genre pass writes a row per song: only a genre beside a tag that changed moves it.
  "INSERT ON track_genre_decisions WHEN NEW.genre IS NOT NULL",
  "DELETE ON track_genre_decisions WHEN OLD.genre IS NOT NULL",
  `UPDATE OF own, genre, confirmed, replaces_tag ON track_genre_decisions
    WHEN NOT (OLD.genre IS NEW.genre AND OLD.own IS NEW.own AND OLD.confirmed = NEW.confirmed
    AND OLD.replaces_tag = NEW.replaces_tag)`,
  "INSERT ON artists",
  "DELETE ON artists",
  "UPDATE OF id, name, sort ON artists",
  "INSERT ON albums",
  "DELETE ON albums",
  "UPDATE OF id ON albums",
  "INSERT ON song_stars",
  "DELETE ON song_stars",
  "UPDATE OF song_id, added_at, deleted ON song_stars",
  "INSERT ON dislikes",
  "DELETE ON dislikes",
  "UPDATE OF song_key, artists, disliked_at, deleted ON dislikes",
  "INSERT ON play_events",
  "DELETE ON play_events",
  // Progress of a play that says nothing either side reads the same profile, whichever
  // listened time a page saw: the row keeps its place in the (started_at, id) walk.
  // A play's song is its song's file, or its video's, or the Library song with its video id or key.
  `UPDATE OF track_id, video_id, recording_key, song_id, started_at, listened_ms, end_reason, removed ON play_events
    WHEN NOT (
    OLD.track_id IS NEW.track_id AND OLD.video_id IS NEW.video_id AND OLD.song_id IS NEW.song_id
    AND OLD.recording_key IS NEW.recording_key AND OLD.started_at = NEW.started_at
    AND OLD.removed = NEW.removed
    AND ${SAYS_NOTHING("OLD")} AND ${SAYS_NOTHING("NEW")})`,
];

/**
 * Counts taste writes on this connection, in TEMP objects: nothing in the Library's schema
 * changes, and they go with the connection. Idempotent.
 */
export const watchTasteSources = (db: LibraryDatabase): void => {
  db.run(sql`CREATE TEMP TABLE IF NOT EXISTS taste_writes (n INTEGER NOT NULL)`);
  db.run(sql`INSERT INTO temp.taste_writes (n)
    SELECT 0 WHERE NOT EXISTS (SELECT 1 FROM temp.taste_writes)`);
  TASTE_WRITES.forEach((write, i) => {
    db.run(
      sql.raw(`CREATE TEMP TRIGGER IF NOT EXISTS taste_write_${i} AFTER ${write}
        BEGIN UPDATE taste_writes SET n = n + 1; END`),
    );
  });
};

/** A constant-size stamp: taste writes on this connection, and commits by any other. */
export const tasteRevision = (db: LibraryDatabase): string => {
  const row = db.get<{ writes: number; external: number }>(sql`
    SELECT (SELECT n FROM temp.taste_writes) AS writes, data_version AS external
    FROM pragma_data_version`)!;
  return `${row.writes}:${row.external}`;
};

/** Taste needs artist identity only; no per-artist Library counts or artwork. */
export const tasteArtistsPage = (db: LibraryDatabase, after: number) =>
  db.all<{ id: number; name: string }>(sql`
    SELECT a.id, a.name FROM artists a WHERE a.id > ${after} ORDER BY a.id LIMIT ${GRAPH_PAGE_SIZE}`);
