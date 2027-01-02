/**
 * What Even Shuffle knows of the Library's songs: each one's primary artist,
 * genre and album. Kept free of Expo so the store tests run it against a real
 * SQLite (`testDatabase.ts`).
 */
import { UNKNOWN_ALBUM, UNKNOWN_ARTIST, libraryTrackIds, type ShuffleSong } from "@wave/core";
import { eq, inArray, sql } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import type { ArtistRow, SongRow } from "../types.ts";

/** A song's names as Even Shuffle compares them: the Unknown stand-ins count as unknown. */
const shuffleSong = (artist: string, genre: string | null, album: string): ShuffleSong => ({
  artist: artist === UNKNOWN_ARTIST ? null : artist,
  genre,
  album: album === UNKNOWN_ALBUM ? null : album,
});

/**
 * Each of the Library songs among [trackIds]' primary artist, genre and
 * album, by track id (Core's `ShuffleSong`); other songs are left out. The
 * Unknown Artist and Unknown Album stand-ins count as unknown.
 */
export const shuffleSongs = (
  db: LibraryDatabase,
  trackIds: readonly string[],
): Map<string, ShuffleSong> =>
  new Map(
    chunks(libraryTrackIds(trackIds)).flatMap((some) =>
      db
        .select({
          id: schema.tracks.id,
          artist: schema.artists.name,
          genre: schema.genres.name,
          album: schema.albums.title,
        })
        .from(schema.tracks)
        .innerJoin(schema.artists, eq(schema.artists.id, schema.tracks.artistId))
        .innerJoin(schema.albums, eq(schema.albums.id, schema.tracks.albumId))
        .leftJoin(schema.genres, eq(schema.genres.id, schema.tracks.genreId))
        .where(inArray(schema.tracks.id, some))
        .all()
        .map(({ id, artist, genre, album }): [string, ShuffleSong] => [
          String(id),
          shuffleSong(artist, genre, album),
        ]),
    ),
  );

/** Where the Library stood among this connection's writes when a list was asked for (`markShuffleWrites`). */
export interface ShuffleMark {
  readonly db: LibraryDatabase;
  readonly at: number;
}

/** A whole list as read, and the mark taken before asking for it; null when none was. */
export interface MarkedRows<Row> {
  readonly rows: readonly Row[];
  readonly mark: ShuffleMark | null;
}

const WRITE_KINDS = ["track", "artist", "album", "genre"] as const;
type WriteKind = (typeof WRITE_KINDS)[number];

/** The writes that can change what `shuffleSongs` gives of a song already in the Library. */
const SHUFFLE_WRITES: readonly (readonly [WriteKind, string])[] = [
  ["track", "DELETE ON tracks"],
  [
    "track",
    `UPDATE OF artist_id, album_id, genre_id ON tracks
      WHEN OLD.artist_id IS NOT NEW.artist_id OR OLD.album_id IS NOT NEW.album_id
        OR OLD.genre_id IS NOT NEW.genre_id`,
  ],
  ["artist", "UPDATE OF name ON artists WHEN OLD.name IS NOT NEW.name"],
  ["album", "UPDATE OF title ON albums WHEN OLD.title IS NOT NEW.title"],
  ["genre", "UPDATE OF name ON genres WHEN OLD.name IS NOT NEW.name"],
];

/** Past this many changes since a list was read, the songs are read again rather than sorted out. */
const MOST_CHANGES = 500;

const watched = new WeakSet<LibraryDatabase>();

/**
 * Keeps which songs, artists, albums and genres changed, each at its last change, in TEMP
 * objects: nothing in the Library's schema changes, and they go with the connection. Only the
 * connection that writes the Library can have them.
 */
const watchShuffleWrites = (db: LibraryDatabase): void => {
  if (watched.has(db)) return;
  db.run(sql`CREATE TEMP TABLE IF NOT EXISTS shuffle_writes (
    at INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, id INTEGER NOT NULL, UNIQUE (kind, id))`);
  SHUFFLE_WRITES.forEach(([kind, write], i) => {
    const row = write.startsWith("DELETE") ? "OLD" : "NEW";
    // Deleted first rather than replaced: a trigger's OR clause gives way to its statement's own.
    db.run(
      sql.raw(`CREATE TEMP TRIGGER IF NOT EXISTS shuffle_write_${i} AFTER ${write}
        BEGIN
          DELETE FROM shuffle_writes WHERE kind = '${kind}' AND id = ${row}.id;
          INSERT INTO shuffle_writes (kind, id) VALUES ('${kind}', ${row}.id);
        END`),
    );
  });
  watched.add(db);
};

/**
 * Marks where the Library stands now, on the connection that writes it: taken before a list is
 * asked for, every later change is one the list may not have (`heldShuffleSongs`).
 */
export const markShuffleWrites = (db: LibraryDatabase): ShuffleMark => {
  watchShuffleWrites(db);
  const row = db.get<{ at: number }>(
    sql`SELECT coalesce(max(at), 0) AS at FROM temp.shuffle_writes`,
  );
  return { db, at: row?.at ?? 0 };
};

/** What changed since [mark], by kind, or null when that's too much to sort out. */
const changedSince = (mark: ShuffleMark): ReadonlyMap<WriteKind, ReadonlySet<number>> | null => {
  const rows = mark.db.all<{ kind: WriteKind; id: number }>(
    sql`SELECT kind, id FROM temp.shuffle_writes WHERE at > ${mark.at} LIMIT ${MOST_CHANGES + 1}`,
  );
  if (rows.length > MOST_CHANGES) return null;
  const changed = new Map(WRITE_KINDS.map((kind) => [kind, new Set<number>()]));
  for (const { kind, id } of rows) changed.get(kind)!.add(id);
  return changed;
};

/**
 * `shuffleSongs` from the Library's [songs] and [artists] in memory: what they know of
 * [trackIds], and the Library songs still to read, those they don't have and those changed since
 * they were read. Every song is to be read when the lists can't be told current.
 */
export const heldShuffleSongs = (
  db: LibraryDatabase,
  trackIds: readonly string[],
  songs: MarkedRows<Pick<SongRow, "id" | "artistId" | "albumId" | "album" | "genre">>,
  artists: MarkedRows<Pick<ArtistRow, "id" | "name">>,
): { readonly known: Map<string, ShuffleSong>; readonly missing: readonly string[] } => {
  const known = new Map<string, ShuffleSong>();
  const wanted = new Set(libraryTrackIds(trackIds));
  const marks = [songs.mark, artists.mark];
  const since = marks.reduce((a, b) => (a === null || b === null ? null : a.at < b.at ? a : b));
  const changed =
    since === null || marks.some((mark) => mark?.db !== db) ? null : changedSince(since);
  // A song's row names its genre without its id, so any renamed genre could be its own.
  if (changed !== null && changed.get("genre")!.size === 0) {
    const names = new Map<number, string>();
    for (const { id, name } of artists.rows)
      if (!changed.get("artist")!.has(id)) names.set(id, name);
    for (const { id, artistId, albumId, album, genre } of songs.rows) {
      if (!wanted.has(id)) continue;
      const artist = names.get(artistId);
      if (artist === undefined) continue;
      if (changed.get("track")!.has(id) || changed.get("album")!.has(albumId)) continue;
      wanted.delete(id);
      known.set(String(id), shuffleSong(artist, genre, album));
    }
  }
  return { known, missing: [...wanted].map(String) };
};
