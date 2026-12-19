/**
 * The streamed songs rankings show, from their plays: each video's song as the
 * queue had it when its latest play started. Kept free of Expo so the store
 * tests run it against a real SQLite (`testDatabase.ts`).
 */
import { readSnapshotSongVideoId, type PlaySnapshot, type YtAlbumSong } from "@wave/core";
import { and, isNotNull, max, sql, type SQL } from "drizzle-orm";

import { artworkUri } from "../artworkUri.ts";
import { chunks } from "./chunks.ts";

import type { LibraryDatabase } from "./database.ts";
import { playEvents } from "./schema.ts";

/**
 * Each video [videos] selects (a statement of one column) with its latest play
 * that kept [kept], and that play's duration. One read for all the videos:
 * grouped with a single max(), SQLite takes the kept column from the row with
 * the latest start.
 */
const latestKept = <K>(
  db: LibraryDatabase,
  videos: SQL,
  kept: typeof playEvents.streamedSong | typeof playEvents.snapshot,
): LatestKept<K>[] =>
  db
    .select({
      videoId: playEvents.videoId,
      kept,
      durationMs: playEvents.durationMs,
      startedAt: max(playEvents.startedAt),
    })
    .from(playEvents)
    .where(and(sql`${playEvents.videoId} IN (${videos})`, isNotNull(kept)))
    .groupBy(playEvents.videoId)
    .all() as LatestKept<K>[];

interface LatestKept<K> {
  readonly videoId: string | null;
  readonly kept: K | null;
  readonly durationMs: number | null;
}

/** A video's song from its latest play's [snapshot], with that play's [durationMs]. */
const snapshotSong = (
  videoId: string,
  snapshot: PlaySnapshot,
  durationMs: number | null,
): YtAlbumSong => ({
  videoId,
  title: snapshot.title,
  artists: snapshot.artist === "" ? [] : [snapshot.artist],
  album: snapshot.album,
  durationMs,
  artworkUrl: snapshot.artworkUrl ?? null,
  explicit: false,
  albumId: null,
});

/**
 * A video's song: its latest [kept] song, else made from its latest [snapshot]
 * with that play's [durationMs]; null when its plays kept neither.
 */
const keptSongOf = (
  videoId: string,
  kept: YtAlbumSong | null | undefined,
  snapshot: PlaySnapshot | null | undefined,
  durationMs: number | null,
): YtAlbumSong | null =>
  kept ?? (snapshot == null ? null : snapshotSong(videoId, snapshot, durationMs));

/** A snapshot song (Core's `snapshotSongVideoId`) as its song keeps it. */
interface SnapshotSongRow {
  /** The id it was asked by: Core's `snapshotSongVideoId`. */
  readonly wanted: string;
  readonly title: string;
  readonly artist: string;
  readonly album: string | null;
  readonly durationMs: number | null;
  readonly artworkUrl: string | null;
  /** Its own cover's thumbnail, from a file it once had. */
  readonly thumbPath: string | null;
  /** A video stored on it since (`linkSongVideo`), which it plays. */
  readonly videoId: string | null;
}

/**
 * The songs those of [videoIds] that are snapshot songs' (Core's `snapshotSongVideoId`) stand
 * for, as they keep them, by song id (its primary key) and their videos by the song's aliases.
 */
const snapshotSongRows = (db: LibraryDatabase, videoIds: readonly string[]): SnapshotSongRow[] => {
  const wanted = [...new Set(videoIds)].flatMap((videoId) => {
    const songId = readSnapshotSongVideoId(videoId);
    return songId === null ? [] : [{ videoId, songId }];
  });
  return chunks(wanted).flatMap((some) =>
    db.all<SnapshotSongRow>(
      sql`SELECT json_extract(w.value, '$.videoId') AS "wanted", s.title AS "title",
          s.artist AS "artist", s.album AS "album", s.duration_ms AS "durationMs",
          s.artwork_url AS "artworkUrl", art.thumb_path AS "thumbPath",
          (SELECT substr(a.alias, 3) FROM song_aliases AS a
            WHERE a.song_id = s.id AND a.alias >= 'v:' AND a.alias < 'v;' LIMIT 1) AS "videoId"
        FROM json_each(${JSON.stringify(some)}) AS w
        JOIN songs AS s ON s.id = json_extract(w.value, '$.songId')
        LEFT JOIN artwork AS art ON art.hash = s.artwork_hash`,
    ),
  );
};

/**
 * A snapshot song as a YT Music song (#2472): its credit and cover, by the video stored on it,
 * else by the id it was asked by, which a tap searches YouTube Music for.
 */
const snapshotSongOf = (row: SnapshotSongRow): YtAlbumSong => ({
  videoId: row.videoId ?? row.wanted,
  title: row.title,
  artists: row.artist === "" ? [] : [row.artist],
  album: row.album,
  durationMs: row.durationMs,
  artworkUrl: row.artworkUrl ?? artworkUri(row.thumbPath) ?? null,
  explicit: false,
  albumId: null,
});

/**
 * The song of each of [videoIds] from its latest play that kept one, by video
 * id; a video whose plays kept only their snapshot (from another phone) is
 * made from that. A video never streamed here is left out. A snapshot song's id
 * (Core's `snapshotSongVideoId`) gives that song as it keeps it (`snapshotSongOf`).
 */
export const streamedSongsOf = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): Map<string, YtAlbumSong> => {
  const wanted = [...new Set(videoIds)];
  if (wanted.length === 0) return new Map();
  const ids = (list: readonly string[]) =>
    sql`SELECT value FROM json_each(${JSON.stringify(list)})`;
  const durations = new Map<string | null, number | null>();
  const latest = <K>(rows: readonly LatestKept<K>[]) =>
    new Map(
      rows.map((row) => {
        durations.set(row.videoId, row.durationMs);
        return [row.videoId, row.kept] as const;
      }),
    );
  const kept = latest(latestKept<YtAlbumSong>(db, ids(wanted), playEvents.streamedSong));
  const unkept = wanted.filter((videoId) => kept.get(videoId) == null);
  const snapshots =
    unkept.length === 0
      ? new Map<string | null, PlaySnapshot | null>()
      : latest(latestKept<PlaySnapshot>(db, ids(unkept), playEvents.snapshot));
  const songs = new Map<string, YtAlbumSong>();
  for (const row of snapshotSongRows(db, wanted)) songs.set(row.wanted, snapshotSongOf(row));
  for (const videoId of wanted) {
    if (songs.has(videoId)) continue;
    const song = keptSongOf(
      videoId,
      kept.get(videoId),
      snapshots.get(videoId),
      durations.get(videoId) ?? null,
    );
    if (song !== null) songs.set(videoId, song);
  }
  return songs;
};

/**
 * What `streamedSongsOf` reads for the videos [videos] selects (a statement of
 * one `videoId` column), statements only: each video's latest kept song and
 * latest snapshot, however many videos. `streamedSongsSteps` works them out.
 */
export const streamedSongRows = (db: LibraryDatabase, videos: SQL) => ({
  kept: latestKept<YtAlbumSong>(db, videos, playEvents.streamedSong),
  snapshots: latestKept<PlaySnapshot>(db, videos, playEvents.snapshot),
});

/**
 * What `streamedSongsOf` reads for [videoIds], statements only, for `streamedSongsSteps` to
 * work out (#1452): a replayed read maps the rows once, in steps, and runs nothing per song.
 */
export const streamedSongsRead = (db: LibraryDatabase, videoIds: readonly string[]) => ({
  wanted: videoIds.map((videoId) => ({ videoId })),
  rows: streamedSongRows(
    db,
    sql`SELECT value FROM json_each(${JSON.stringify([...new Set(videoIds)])})`,
  ),
  snapshotSongs: snapshotSongRows(db, videoIds),
});

/** What `streamedSongRows` read. */
export type StreamedSongRows = ReturnType<typeof streamedSongRows>;

/**
 * `streamedSongsOf` for each of [wanted]'s videos from [rows], read for them
 * (`streamedSongRows`): a row or a wanted video per step. [rows] is left as it is.
 */
export function* streamedSongsSteps(
  wanted: readonly { readonly videoId: string }[],
  rows: StreamedSongRows,
  snapshotSongs: readonly SnapshotSongRow[] = [],
): Generator<void, Map<string, YtAlbumSong>> {
  const kept = new Map<string | null, YtAlbumSong | null>();
  for (const row of rows.kept) {
    kept.set(row.videoId, row.kept);
    yield;
  }
  const snapshots = new Map<string | null, LatestKept<PlaySnapshot>>();
  for (const row of rows.snapshots) {
    snapshots.set(row.videoId, row);
    yield;
  }
  const songs = new Map<string, YtAlbumSong>();
  for (const row of snapshotSongs) {
    songs.set(row.wanted, snapshotSongOf(row));
    yield;
  }
  for (const { videoId } of wanted) {
    yield;
    if (songs.has(videoId)) continue;
    const snapshot = snapshots.get(videoId);
    const song = keptSongOf(
      videoId,
      kept.get(videoId),
      snapshot?.kept,
      snapshot?.durationMs ?? null,
    );
    if (song !== null) songs.set(videoId, song);
  }
  return songs;
}
