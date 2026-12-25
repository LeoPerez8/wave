/**
 * The rows behind a link to an album or artist (Go to Album / Artist, Now
 * Playing, an album's artist), read ahead so the screen it opens draws its
 * header on the first frame. Kept free of Expo so the store tests run it
 * against a real SQLite (`testDatabase.ts`).
 */
import { followArtistKey } from "@wave/core";
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";

import type { AlbumRow, ArtistRow } from "../types.ts";
import { selectAlbums } from "./albums.ts";
import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";

export interface LinkIds {
  readonly albumId?: number | undefined;
  readonly artistId?: number | undefined;
}

export interface LinkRows {
  /** Null when not asked for or gone from the library. */
  readonly album: AlbumRow | null;
  readonly artist: ArtistRow | null;
}

/**
 * One artist's row as `selectArtists` lists it, but counted from that
 * artist's own credits (by index) rather than from every song's links: a
 * menu opening or a track change reads it, so it must stay cheap. Null for an
 * artist with no songs, as the list leaves them out.
 */
const selectArtistRow = (db: LibraryDatabase, artistId: number): ArtistRow | null =>
  db.all<ArtistRow>(sql`
    SELECT * FROM (
      SELECT artists.id AS "id", artists.name AS "name", artists.sort AS "sort",
        (SELECT count(*) FROM albums WHERE albums.album_artist_id = artists.id) AS "albumCount",
        (SELECT count(*) FROM tracks
          WHERE tracks.id IN (SELECT track_id FROM track_artists WHERE artist_id = artists.id)
          OR tracks.album_id IN (SELECT album_id FROM album_artists WHERE artist_id = artists.id)
        ) AS "trackCount",
        artwork.thumb_path AS "thumbPath", artwork.path AS "artworkPath"
      FROM artists LEFT JOIN artwork ON artwork.hash = artists.artwork_hash
      WHERE artists.id = ${artistId}
    ) WHERE "trackCount" > 0`)[0] ?? null;

/** The album and artist rows, as their lists show them, of the links asked for. */
export const selectLinkRows = (db: LibraryDatabase, { albumId, artistId }: LinkIds): LinkRows => ({
  album:
    albumId === undefined ? null : (selectAlbums(db, eq(schema.albums.id, albumId))[0] ?? null),
  artist: artistId === undefined ? null : selectArtistRow(db, artistId),
});

/** What a song can play from whose name the Library has. */
export type NamedKind = "playlist" | "artist" | "genre";

/**
 * The name alone of the playlist, artist or genre [id], by its key: what Now Playing's header says.
 * Null once it's deleted or gone.
 */
export const selectNameOf = (db: LibraryDatabase, kind: NamedKind, id: number): string | null => {
  const { playlists, artists, genres } = schema;
  if (kind === "playlist")
    return (
      db
        .select({ name: playlists.name })
        .from(playlists)
        .where(and(eq(playlists.id, id), eq(playlists.deleted, false)))
        .get()?.name ?? null
    );
  const table = kind === "artist" ? artists : genres;
  return db.select({ name: table.name }).from(table).where(eq(table.id, id)).get()?.name ?? null;
};

/** The artists of some names and the albums credited to them, as their lists show them. */
export interface NamedRows {
  readonly artists: readonly ArtistRow[];
  readonly albums: readonly AlbumRow[];
}

/**
 * What the Library has under [names], found by index, with the album [albumId] when it's asked for:
 * enough for a tap on one of their pages to be decided (Core's `pageDestination`) before the whole
 * Library is in memory.
 */
export const selectNamedRows = (
  db: LibraryDatabase,
  names: readonly string[],
  albumId?: number | null,
): NamedRows => {
  const { artists, albums, albumArtists } = schema;
  const keys = new Set(names.map(followArtistKey));
  const ids = db
    .select({ id: artists.id, name: artists.name })
    .from(artists)
    // A row from before names were keyed has no key yet.
    .where(or(inArray(artists.followKey, [...keys]), isNull(artists.followKey)))
    .orderBy(artists.sort, artists.id)
    .all()
    .flatMap(({ id, name }) => (keys.has(followArtistKey(name)) ? [id] : []));
  if (ids.length === 0 && albumId == null) return { artists: [], albums: [] };
  const credited = inArray(
    albums.id,
    db
      .select({ id: albumArtists.albumId })
      .from(albumArtists)
      .where(inArray(albumArtists.artistId, ids)),
  );
  return {
    artists: ids.flatMap((id) => selectArtistRow(db, id) ?? []),
    albums: selectAlbums(db, albumId == null ? credited : or(credited, eq(albums.id, albumId))),
  };
};
