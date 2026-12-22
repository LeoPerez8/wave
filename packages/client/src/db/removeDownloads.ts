/**
 * What Remove Downloads reads of a playlist's or album's files (#2657): each with the reasons it
 * could have to stay, for Core's `downloadsRemoval` to decide. A file is judged as its song
 * (`songs.ts`), so a star or an entry on another copy or on its stream counts; what can't be
 * told is null, and stays. The delete itself is a song's Delete (`missingSongs.ts`). Kept free of
 * Expo so the store tests run it against a real SQLite.
 */
import { markedVideoGone, readPlaylistEntrySong, type DownloadedSong } from "@wave/core";
import { sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { leavingFileSongs, leavingPlaySource } from "./songItems.ts";

/** Whose files: a Library playlist's, a Library album's, or a streamed list's Library [trackIds]. */
export type DownloadsOf =
  | { readonly kind: "playlist"; readonly id: number }
  | { readonly kind: "album"; readonly id: number }
  | { readonly kind: "tracks"; readonly trackIds: readonly number[] };

/** One of the files, with the video it was downloaded from or streams as. */
export interface DownloadedFile extends DownloadedSong {
  readonly videoId: string | null;
}

export interface ListDownloads {
  /** Every song of the list is a file here, and one of them was downloaded from YouTube Music. */
  readonly downloaded: boolean;
  readonly songs: readonly DownloadedFile[];
}

const json = (values: readonly unknown[]) =>
  sql`(SELECT value FROM json_each(${JSON.stringify(values)}))`;

/**
 * Whether playlist [playlistId] is all downloaded: each live entry plays a file here, and one was
 * downloaded from YouTube Music (a playlist of the owner's own files offers no download entry).
 */
export const playlistDownloaded = (db: LibraryDatabase, playlistId: number): boolean =>
  db
    .all<{ whole: number | null; some: number | null }>(
      sql`SELECT min(t.path IS NOT NULL) AS "whole", max(t.video_id IS NOT NULL) AS "some"
      FROM playlist_items AS i LEFT JOIN tracks AS t ON t.id = i.track_id
      WHERE i.playlist_id = ${playlistId} AND i.deleted = 0`,
    )
    .every((row) => row.whole === 1 && row.some === 1);

/** Every playlist that is all downloaded (`playlistDownloaded`), in one grouped read. */
export const selectDownloadedPlaylists = (db: LibraryDatabase): number[] =>
  db
    .all<{ id: number }>(
      sql`SELECT i.playlist_id AS "id" FROM playlist_items AS i
        LEFT JOIN tracks AS t ON t.id = i.track_id WHERE i.deleted = 0 GROUP BY i.playlist_id
        HAVING min(t.path IS NOT NULL) = 1 AND max(t.video_id IS NOT NULL) = 1`,
    )
    .map((row) => row.id);

/** Whether album [albumId] is all downloaded, as `playlistDownloaded` tells it. */
export const albumDownloaded = (db: LibraryDatabase, albumId: number): boolean =>
  db
    .all<{ whole: number | null; some: number | null }>(
      sql`SELECT min(path IS NOT NULL) AS "whole", max(video_id IS NOT NULL) AS "some"
      FROM tracks WHERE album_id = ${albumId}`,
    )
    .every((row) => row.whole === 1 && row.some === 1);

const trackIdsOf = (db: LibraryDatabase, list: DownloadsOf): readonly number[] => {
  switch (list.kind) {
    case "tracks":
      return [...new Set(list.trackIds)];
    case "album":
      return db
        .all<{ id: number }>(sql`SELECT id AS "id" FROM tracks WHERE album_id = ${list.id}`)
        .map((row) => row.id);
    case "playlist":
      // An entry still kept as a stream while the Library has its song is that song's files.
      return db
        .all<{ id: number }>(
          sql`WITH live AS (SELECT i.track_id, i.song_id FROM playlist_items AS i
              JOIN playlists AS p ON p.id = i.playlist_id
              WHERE i.playlist_id = ${list.id} AND i.deleted = 0 AND p.deleted = 0)
            SELECT track_id AS "id" FROM live WHERE track_id IS NOT NULL
            UNION SELECT f.track_id FROM live JOIN song_files AS f ON f.song_id = live.song_id
              WHERE live.track_id IS NULL`,
        )
        .map((row) => row.id);
  }
};

/** Those of [videoIds] YouTube said are gone, as an entry holding one is marked. */
const goneVideos = (db: LibraryDatabase, videoIds: readonly string[]): ReadonlySet<string> => {
  const gone = new Set<string>();
  for (const some of chunks([...new Set(videoIds)])) {
    const rows = db.all<{ ytSong: string }>(
      sql`SELECT yt_song AS "ytSong" FROM playlist_items WHERE yt_song IS NOT NULL
        AND ${schema.videoIdIn(schema.playlistItems.ytSong)} IN ${json(some)}`,
    );
    for (const { ytSong } of rows) {
      const entry = markedVideoGone(ytSong) ? readPlaylistEntrySong(ytSong) : null;
      if (entry?.source === "stream") gone.add(entry.song.videoId);
    }
  }
  return gone;
};

interface FileRow {
  readonly id: number;
  readonly path: string;
  readonly title: string;
  readonly artist: string;
  readonly sizeBytes: number;
  readonly videoId: string | null;
  readonly songId: number | null;
  readonly starred: number;
  readonly held: number;
}

/**
 * [list]'s files here. A file is in another playlist when a live entry of a live playlist, other
 * than the list itself, holds it, its song or its video; an entry no song is linked to yet (one a
 * sync just brought) counts by its title. It is on YouTube Music when its entries would stream
 * once it's gone (`leavingPlaySource`), unless YouTube said that video is gone.
 */
export const selectListDownloads = (db: LibraryDatabase, list: DownloadsOf): ListDownloads => {
  const ids = trackIdsOf(db, list);
  const own = list.kind === "playlist" ? list.id : -1;
  const elsewhere = sql`SELECT 1 FROM playlist_items AS playlist_items
    JOIN playlists AS p ON p.id = playlist_items.playlist_id
    WHERE playlist_items.deleted = 0 AND p.deleted = 0 AND playlist_items.playlist_id <> ${own}`;
  const video = schema.videoIdIn(schema.playlistItems.ytSong);
  const rows = chunks(ids).flatMap((some) =>
    db.all<FileRow>(
      sql`SELECT t.id AS "id", t.path AS "path", t.title AS "title", t.artist_credit AS "artist",
          t.size_bytes AS "sizeBytes", t.video_id AS "videoId", f.song_id AS "songId",
          EXISTS (SELECT 1 FROM song_stars AS s WHERE s.song_id = f.song_id AND s.deleted = 0)
            AS "starred",
          (EXISTS (${elsewhere} AND playlist_items.track_id = t.id)
            OR EXISTS (${elsewhere} AND playlist_items.song_id = f.song_id)
            OR EXISTS (${elsewhere} AND playlist_items.yt_song IS NOT NULL AND ${video} = t.video_id)
            OR EXISTS (${elsewhere} AND playlist_items.yt_song IS NOT NULL
              AND playlist_items.song_id IS NULL AND playlist_items.match_title = t.match_title))
            AS "held"
        FROM tracks AS t LEFT JOIN song_files AS f ON f.track_id = t.id
        WHERE t.path IS NOT NULL AND t.id IN ${json(some)}`,
    ),
  );
  const songs = leavingFileSongs(
    db,
    rows.map((row) => row.id),
  );
  const files = rows.map((row) => {
    const videoIds = songs.get(row.id)?.videoIds ?? [];
    const plays = leavingPlaySource(row, { file: null, videoIds });
    return { row, videoId: plays.kind === "stream" ? plays.videoId : null };
  });
  const gone = goneVideos(
    db,
    files.flatMap(({ videoId }) => (videoId === null ? [] : [videoId])),
  );
  return {
    downloaded:
      list.kind === "playlist"
        ? playlistDownloaded(db, list.id)
        : list.kind === "album"
          ? albumDownloaded(db, list.id)
          : rows.length === ids.length && rows.some((row) => row.videoId !== null),
    songs: files.map(({ row, videoId }) => ({
      id: row.id,
      path: row.path,
      title: row.title,
      sizeBytes: row.sizeBytes,
      videoId,
      // Without its song, neither its star nor the entries on its other copies can be told.
      inAnotherPlaylist: row.held === 1 ? true : row.songId === null ? null : false,
      starred: row.songId === null ? null : row.starred === 1,
      onYouTubeMusic: videoId !== null && videoId !== "" && !gone.has(videoId),
    })),
  };
};
