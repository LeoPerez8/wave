/**
 * Disliked songs (`schema.dislikes`, Core's `DislikedSong`): kept by the
 * identity favorites use, with each song as it was listed when disliked.
 * Core's `dislikes.ts` decides what a dislike changes; this only keeps them.
 * Each change is stamped for the Wave account (`stamped`), and a removed
 * dislike stays as a tombstone until the account has it (`syncRows.ts`).
 * Kept free of Expo for the store tests.
 */
import { ytTrackId, type DislikedSong, type ListedDislike } from "@wave/core";
import { and, desc, eq, inArray, like, notLike, sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { selectSongsWithIds } from "./songOrder.ts";
import { stamped } from "./sync.ts";
import type { TrackRow } from "./tracks.ts";

/** SQLite caps the variables in one statement; batches stay well under it. */
const BATCH = 200;

/**
 * Keeps [songs] as disliked since [now], each once by its key: one disliked
 * already keeps when it was, and takes the song as it's listed now. One whose
 * dislike was removed is disliked anew, since [now].
 */
export const setDislikes = (
  db: LibraryDatabase,
  songs: readonly Omit<DislikedSong, "dislikedAt">[],
  now: number,
): void => {
  const t = schema.dislikes;
  const rows = [
    ...new Map(
      songs.map((song) => [
        song.key,
        {
          songKey: song.key,
          title: song.title,
          artists: JSON.stringify(song.artists),
          durationMs: song.durationMs,
          dislikedAt: now,
          changedAt: now,
        },
      ]),
    ).values(),
  ];
  if (rows.length === 0) return;
  db.transaction((tx) => {
    for (let start = 0; start < rows.length; start += BATCH) {
      tx.insert(t)
        .values(rows.slice(start, start + BATCH))
        .onConflictDoUpdate({
          target: t.songKey,
          set: {
            title: sql.raw(`excluded."title"`),
            artists: sql.raw(`excluded."artists"`),
            durationMs: sql.raw(`excluded."duration_ms"`),
            dislikedAt: sql`CASE WHEN ${t.deleted} THEN ${now} ELSE ${t.dislikedAt} END`,
            deleted: false,
            ...stamped(t, now),
          },
        })
        .run();
    }
  });
};

/**
 * Removes the dislikes kept under [keys] at [now]: each stays as a tombstone, as an unstarred
 * favorite does. Returns those it removed, for Undo (`restoreDislikes`).
 */
export const removeDislikes = (
  db: LibraryDatabase,
  keys: readonly string[],
  now: number,
): DislikedSong[] => {
  const t = schema.dislikes;
  const ids = [...new Set(keys)];
  if (ids.length === 0) return [];
  return db.transaction((tx) => {
    const removed: DislikedSong[] = [];
    for (let start = 0; start < ids.length; start += BATCH) {
      removed.push(
        ...tx
          .update(t)
          .set({ deleted: true, ...stamped(t, now) })
          .where(and(inArray(t.songKey, ids.slice(start, start + BATCH)), eq(t.deleted, false)))
          .returning()
          .all()
          .map(readDislike),
      );
    }
    return removed;
  });
};

/**
 * Undo of a removal: the songs [removed] are disliked again since when they were, stamped now so
 * the Wave account takes it over the removal. One disliked again meanwhile stays as it is, and
 * one starred meanwhile stays a favorite, which isn't disliked.
 */
export const restoreDislikes = (
  db: LibraryDatabase,
  removed: readonly DislikedSong[],
  now: number,
): void => {
  const t = schema.dislikes;
  db.transaction((tx) => {
    for (const { key, dislikedAt } of removed)
      tx.update(t)
        .set({ dislikedAt, deleted: false, ...stamped(t, now) })
        .where(and(eq(t.songKey, key), eq(t.deleted, true)))
        .run();
    const restored = new Set(removed.map(({ key }) => key));
    const starred = selectStarredDislikes(tx).flatMap(({ songKey }) =>
      restored.has(songKey) ? [songKey] : [],
    );
    removeDislikes(tx, starred, now);
  });
};

/**
 * The songs both starred and disliked, with each mark's stamp. A song's star meets the dislike
 * kept under one of its files' Track id, or under one of its videos.
 */
export const selectStarredDislikes = (db: LibraryDatabase) =>
  db.all<{
    songKey: string;
    songId: number;
    dislikedAt: number;
    dislikedBy: string;
    starredAt: number;
    starredBy: string;
  }>(sql`SELECT d.song_key AS "songKey", s.song_id AS "songId", d.changed_at AS "dislikedAt",
      d.phone_id AS "dislikedBy", s.changed_at AS "starredAt", s.phone_id AS "starredBy"
    FROM dislikes AS d
    JOIN song_files AS f ON f.track_id = CAST(d.song_key AS INTEGER)
    JOIN song_stars AS s ON s.song_id = f.song_id
    WHERE NOT d.deleted AND NOT s.deleted AND d.song_key NOT LIKE ${`${YT_KEY}%`}
    UNION
    SELECT d.song_key, s.song_id, d.changed_at, d.phone_id, s.changed_at, s.phone_id
    FROM dislikes AS d
    JOIN song_aliases AS a ON a.alias = 'v:' || substr(d.song_key, 4)
    JOIN song_stars AS s ON s.song_id = a.song_id
    WHERE NOT d.deleted AND NOT s.deleted AND d.song_key LIKE ${`${YT_KEY}%`}`);

/** The artists kept as [stored], or none when they can't be read. */
const readArtists = (stored: string): string[] => {
  try {
    const value: unknown = JSON.parse(stored);
    return Array.isArray(value)
      ? value.filter((name): name is string => typeof name === "string")
      : [];
  } catch {
    return [];
  }
};

/** A stored dislike as Core reads it. */
const readDislike = ({
  songKey,
  title,
  artists,
  durationMs,
  dislikedAt,
}: typeof schema.dislikes.$inferSelect): DislikedSong => ({
  key: songKey,
  title,
  artists: readArtists(artists),
  durationMs,
  dislikedAt,
});

/** Every dislike kept, the newest first. */
export const selectDislikes = (db: LibraryDatabase): DislikedSong[] =>
  db
    .select()
    .from(schema.dislikes)
    .where(eq(schema.dislikes.deleted, false))
    .orderBy(desc(schema.dislikes.dislikedAt), desc(schema.dislikes.songKey))
    .all()
    .map(readDislike);

/** A Library song a dislike is about: its Track id and the video it was downloaded from. */
export interface DislikedTrack {
  readonly id: number;
  readonly videoId: string;
}

/** How a YT Music song's dislike key starts (Core's `ytTrackId`). */
const YT_KEY = ytTrackId("");

/**
 * The Library's songs the dislikes kept are about, each with its video: one
 * disliked by its video (while streamed, or as Core's `dislikeKey` keeps a
 * downloaded song) and one disliked by its Track id that has a video. Core's
 * `dislikedSongs` reads them, so a dislike answers under both keys. A song
 * with no video is told by its Track id alone and isn't listed.
 */
export const selectDislikedTracks = (db: LibraryDatabase): DislikedTrack[] => {
  const { dislikes, tracks } = schema;
  const columns = { id: tracks.id, videoId: sql<string>`${tracks.videoId}` };
  const byVideo = db
    .select(columns)
    .from(dislikes)
    .innerJoin(tracks, sql`${tracks.videoId} = substr(${dislikes.songKey}, ${YT_KEY.length + 1})`)
    .where(and(eq(dislikes.deleted, false), like(dislikes.songKey, `${YT_KEY}%`)))
    .all();
  const byTrack = db
    .select(columns)
    .from(dislikes)
    .innerJoin(tracks, sql`${tracks.id} = CAST(${dislikes.songKey} AS INTEGER)`)
    .where(
      and(
        eq(dislikes.deleted, false),
        notLike(dislikes.songKey, `${YT_KEY}%`),
        sql`${tracks.videoId} IS NOT NULL`,
      ),
    )
    .all();
  return [...new Map([...byVideo, ...byTrack].map((track) => [track.id, track])).values()];
};

/** How many of a video's newest plays are looked at for a cover. */
const COVER_PLAYS = 10;

/**
 * The online covers [songIds] were last streamed with. Only a streamed play has one, so they are
 * found by the song's videos and its Library file's plays are never read, however many. A video
 * has the same cover on every play: when its newest ones have none, older ones aren't searched. A
 * play removed from Listening History still tells its song's cover, as `songArtwork` reads it.
 */
const selectPlayedCovers = (
  db: LibraryDatabase,
  songIds: readonly number[],
): ReadonlyMap<number, string> => {
  const covers = new Map<number, string>();
  if (songIds.length === 0) return covers;
  const videos = db.all<{ songId: number; artworkUrl: string | null }>(
    sql`SELECT a.song_id AS "songId", (SELECT cover FROM (
        SELECT coalesce(nullif(json_extract(p.streamed_song, '$.artworkUrl'), ''),
          nullif(json_extract(p.snapshot, '$.artworkUrl'), '')) AS cover
        FROM play_events AS p WHERE p.video_id = substr(a.alias, 3)
        ORDER BY p.id DESC LIMIT ${COVER_PLAYS}
      ) WHERE cover IS NOT NULL LIMIT 1) AS "artworkUrl"
      FROM json_each(${JSON.stringify([...new Set(songIds)])}) AS s
      JOIN song_aliases AS a ON a.song_id = s.value AND a.alias >= 'v:' AND a.alias < 'v;'`,
  );
  for (const { songId, artworkUrl } of videos)
    if (artworkUrl !== null && !covers.has(songId)) covers.set(songId, artworkUrl);
  return covers;
};

/**
 * Every dislike kept, the newest first, as Settings › Disliked songs lists it: with the Library's
 * song it is about (by its video, its Track id, or another file of the same song, one with a file
 * first) and, for one with no artwork there, the online cover saved with the song or the candidate
 * catalog, else the one it was last streamed with.
 */
export const selectListedDislikes = (db: LibraryDatabase): ListedDislike<TrackRow>[] => {
  const found = new Map(
    db
      .all<{
        songKey: string;
        songId: number | null;
        trackId: number | null;
        artworkUrl: string | null;
      }>(
        sql`WITH disliked AS (
          SELECT song_key,
            CASE WHEN song_key LIKE ${`${YT_KEY}%`} THEN substr(song_key, ${YT_KEY.length + 1}) END AS video,
            CASE WHEN song_key NOT LIKE ${`${YT_KEY}%`} THEN CAST(song_key AS INTEGER) END AS track
          FROM dislikes WHERE NOT deleted
        ), linked AS (
          SELECT *, coalesce(
            (SELECT song_id FROM song_aliases WHERE alias = 'v:' || disliked.video LIMIT 1),
            (SELECT song_id FROM song_files WHERE track_id = disliked.track)
          ) AS song FROM disliked
        )
        SELECT song_key AS "songKey", song AS "songId",
          coalesce(
            (SELECT id FROM tracks WHERE video_id = linked.video ORDER BY path IS NULL, id LIMIT 1),
            (SELECT id FROM tracks WHERE id = linked.track),
            (SELECT t.id FROM song_files AS f JOIN tracks AS t ON t.id = f.track_id
              WHERE f.song_id = linked.song ORDER BY t.path IS NULL, t.id LIMIT 1)
          ) AS "trackId",
          coalesce(
            (SELECT nullif(artwork_url, '') FROM songs WHERE id = linked.song),
            (SELECT nullif(json_extract(c.song, '$.artworkUrl'), '')
              FROM candidate_songs AS c WHERE c.video_id = linked.video)
          ) AS "artworkUrl"
        FROM linked`,
      )
      .map((row) => [row.songKey, row]),
  );
  const ids = [...found.values()].flatMap(({ trackId }) => trackId ?? []);
  const tracks = new Map(selectSongsWithIds(db, ids).map((track) => [track.id, track]));
  const trackOf = (id: number | null) => (id === null ? null : (tracks.get(id) ?? null));
  const coverless = [...found.values()].flatMap(({ songId, trackId, artworkUrl }) => {
    const track = trackOf(trackId);
    return songId === null || artworkUrl || track?.artworkPath || track?.thumbPath ? [] : songId;
  });
  const played = selectPlayedCovers(db, coverless);
  return selectDislikes(db).map((song) => {
    const { songId = null, trackId = null, artworkUrl = null } = found.get(song.key) ?? {};
    return {
      ...song,
      track: trackOf(trackId),
      artworkUrl: artworkUrl ?? (songId === null ? null : (played.get(songId) ?? null)),
    };
  });
};
