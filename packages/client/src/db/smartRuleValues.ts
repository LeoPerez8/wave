/**
 * What the genre, artist and album rules of a smart playlist (Core's
 * `smartRules.ts`, ticket #2819) read from the Library: each song's genre,
 * album and credited artists by key, which its light row carries, and the
 * names of the Library's genres, artists or albums for the value card (Core's
 * `smartRuleChoices`), which counts their songs from the light rows.
 */
import type { SmartValueName } from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";

/** A Library song's keys for the genre, artist and album rules (Core's `SmartSong`). */
export interface SmartSongTags {
  readonly genreKey: string | null;
  readonly albumKey: string;
  readonly artistKeys: readonly string[];
}

/** Each row of [table] (genres, albums or artists) by id: its key, one string for all its songs. */
const keysById = (db: LibraryDatabase, table: "genres" | "albums" | "artists") =>
  new Map(
    db
      .all<{ id: number; key: string }>(sql`SELECT id AS "id", key AS "key" FROM ${sql.raw(table)}`)
      .map((row) => [row.id, row.key] as const),
  );

/** The artists' keys ([artists], by id) of each parent (an album, a song) in [links], by its id. */
const keysByParent = (
  links: readonly { readonly parent: number; readonly artistId: number }[],
  artists: ReadonlyMap<number, string>,
): Map<number, string[]> => {
  const byParent = new Map<number, string[]>();
  for (const { parent, artistId } of links) {
    const key = artists.get(artistId);
    if (key === undefined) continue;
    const keys = byParent.get(parent);
    if (keys === undefined) byParent.set(parent, [key]);
    else keys.push(key);
  }
  return byParent;
};

/**
 * Every Library song's keys (missing songs too), by id: the genre the Library
 * files it under, its album (title and album artist), and every artist it's
 * credited to with its album artists, as the artist pages count them
 * (`creditedSongs`). Plain reads of ids and of each table's keys, joined
 * here, so a key is read once however many songs share it.
 */
export const smartSongTags = (db: LibraryDatabase): Map<number, SmartSongTags> => {
  const genres = keysById(db, "genres");
  const albums = keysById(db, "albums");
  const artists = keysById(db, "artists");
  const albumArtists = keysByParent(
    db.all<{ parent: number; artistId: number }>(
      sql`SELECT album_id AS "parent", artist_id AS "artistId" FROM album_artists`,
    ),
    artists,
  );
  const credited = keysByParent(
    db.all<{ parent: number; artistId: number }>(
      sql`SELECT track_id AS "parent", artist_id AS "artistId" FROM track_artists`,
    ),
    artists,
  );
  const tags = new Map<number, SmartSongTags>();
  for (const { id, genreId, albumId } of db.all<{
    id: number;
    genreId: number | null;
    albumId: number;
  }>(sql`SELECT id AS "id", genre_id AS "genreId", album_id AS "albumId" FROM tracks`)) {
    const own = credited.get(id) ?? [];
    const extra = (albumArtists.get(albumId) ?? []).filter((key) => !own.includes(key));
    tags.set(id, {
      genreKey: genreId === null ? null : (genres.get(genreId) ?? null),
      albumKey: albums.get(albumId) ?? "",
      artistKeys: extra.length === 0 ? own : [...own, ...extra],
    });
  }
  return tags;
};

/** [songs] with their genre, album and artists' keys from [tags] (`smartSongTags`), by id. */
export const withSmartSongTags = <T extends { readonly id: number }>(
  songs: readonly T[],
  tags: ReadonlyMap<number, SmartSongTags>,
): (T & Partial<SmartSongTags>)[] => songs.map((song) => ({ ...song, ...tags.get(song.id) }));

/**
 * The names of the Library's genres, artists or albums ([field]), each with
 * its key and sort key, an album with its album artist as rows show it; Core
 * counts their songs and leaves out those with none. One plain read of the
 * table.
 */
export const smartRuleNames = (
  db: LibraryDatabase,
  field: "genre" | "artist" | "album",
): SmartValueName[] => {
  if (field === "album") {
    return db.all<SmartValueName>(
      sql`SELECT key AS "key", title AS "name", title_sort AS "sort",
        album_artist_credit AS "artist" FROM albums`,
    );
  }
  return field === "genre"
    ? db.all<SmartValueName>(sql`SELECT key AS "key", name AS "name", sort AS "sort" FROM genres`)
    : db.all<SmartValueName>(sql`SELECT key AS "key", name AS "name", sort AS "sort" FROM artists`);
};
