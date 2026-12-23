/**
 * The album rows every album list reads (Library › Albums, artist and album
 * screens, Auto's Albums tab), and an album's screen. Kept free of Expo so the
 * store tests run it against a real SQLite (`testDatabase.ts`).
 */
import { compareAlbumTracks } from "@wave/core";
import { asc, desc, eq, sql, type SQL } from "drizzle-orm";

import type { AlbumDetail, AlbumRow } from "../types.ts";
import type { LibraryDatabase, RowPage } from "./database.ts";
import * as schema from "./schema.ts";
import { decodedValues } from "./offThreadReads.ts";
import {
  idList,
  albumArtistIds,
  inScope,
  trackIdQuery,
  trackQuery,
  type TrackScope,
} from "./tracks.ts";

/**
 * The albums matching [where] with Tracks in [scope], by title, then album
 * artist (the Library's order), each with its Tracks in [scope] counted;
 * [page] of them if given.
 */
export const selectAlbums = (
  db: LibraryDatabase,
  where: SQL | undefined,
  page?: RowPage,
  scope: TrackScope = "library",
): AlbumRow[] => {
  const { tracks, albums } = schema;
  return decodedValues(
    db,
    sql`SELECT albums.id, albums.title, albums.title_sort,
      albums.album_artist_credit, albums.album_artist_id, ${albumArtistIds},
      albums.year, albums.compilation, count(tracks.id), coalesce(sum(tracks.duration_ms),0),
      artwork.thumb_path, artwork.path, artists.sort, max(tracks.added_at)
    FROM albums
    JOIN artists ON albums.album_artist_id = artists.id
    JOIN tracks ON ${inScope(eq(tracks.albumId, albums.id), scope)}
    LEFT JOIN artwork ON albums.artwork_hash = artwork.hash
    ${where === undefined ? sql.empty() : sql`WHERE ${where}`}
    GROUP BY albums.id ORDER BY albums.title_sort, artists.sort, albums.id
    ${page === undefined ? sql.empty() : sql`LIMIT ${page.limit} OFFSET ${page.offset}`}`,
    albumRow,
  );
};

const albumRow = (row: readonly unknown[]): AlbumRow => ({
  id: row[0] as number,
  title: row[1] as string,
  titleSort: row[2] as string,
  albumArtist: row[3] as string,
  albumArtistId: row[4] as number,
  albumArtistIds: idList(row[5]),
  year: row[6] as number | null,
  compilation: Number(row[7]) === 1,
  trackCount: row[8] as number,
  durationMs: row[9] as number,
  thumbPath: row[10] as string | null,
  artworkPath: row[11] as string | null,
  artistSort: row[12] as string,
  addedAt: row[13] as number,
});

/**
 * An album's screen: its row, its most common genre and its Tracks in
 * [scope] in album order; null when it has none (it's no longer in the Library).
 */
export const selectAlbumDetail = (
  db: LibraryDatabase,
  id: number,
  scope: TrackScope = "library",
): AlbumDetail | null => {
  const { tracks, genres } = schema;
  const album = selectAlbums(db, eq(schema.albums.id, id), undefined, scope)[0];
  if (album === undefined) return null;
  const genre = db
    .select({ name: genres.name })
    .from(tracks)
    .innerJoin(genres, eq(tracks.genreId, genres.id))
    .where(eq(tracks.albumId, id))
    .groupBy(genres.id)
    .orderBy(desc(sql`count(*)`), asc(genres.sort))
    .get();
  const rows = trackQuery(db, scope).where(eq(tracks.albumId, id)).all();
  return { album, genre: genre?.name ?? null, tracks: rows.sort(compareAlbumTracks) };
};

/**
 * `selectAlbumDetail`'s songs, their ids alone and in no order: Add to Playlist's marks (#2415).
 * An album no longer in [scope] has none, as its page has none.
 */
export const selectAlbumSongIds = (
  db: LibraryDatabase,
  id: number,
  scope: TrackScope = "library",
): number[] =>
  trackIdQuery(db, scope)
    .where(eq(schema.tracks.albumId, id))
    .all()
    .map((row) => row.id);
