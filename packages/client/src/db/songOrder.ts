/**
 * The Songs list in pages (#310): the whole list's order as Track ids, read
 * without the rows' details, then what each row shows only for the ids on
 * screen, and full song rows only for what an action needs. Kept free of
 * Expo so the store tests run them against a real SQLite (`testDatabase.ts`).
 */
import {
  canFixSong,
  dateSpineEntries,
  songOrderTerms,
  songSortHasDates,
  songSpineField,
  spineEntries,
  type ExplicitFlag,
  type IndexEntry,
  type LibrarySongSort,
  type PlaylistFindText,
  type SongOrderField,
} from "@wave/core";
import { asc, desc, eq, gt, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";

import { chunks } from "./chunks.ts";
import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";
import { trackAlbumless, trackGenre, trackQuery, type TrackRow } from "./tracks.ts";

/** The Songs list in one sort: every Track's place, its spine and its missing songs. */
export interface SongOrder {
  /** Present only on decoded, unique orders. A copied or filtered array cannot reuse it. */
  readonly index?: {
    readonly ids: readonly number[];
    readonly positions: Pick<ReadonlyMap<number, number>, "get">;
    readonly missing: Pick<ReadonlySet<number>, "has">;
  };
  /** Every Track id, in the sort's order. */
  readonly ids: readonly number[];
  /** The spine's letters, or a date sort's years or months, each with its first row (Core's `spineEntries`). */
  readonly spine: readonly IndexEntry[];
  /** The ids of the missing songs (no file on this phone): taps download them, plays skip them. */
  readonly missing: readonly number[];
}

/** What one row of the Songs list shows. */
export interface SongSummary {
  readonly id: number;
  readonly title: string;
  /** The credit as written ("Ariana Grande, Doja Cat"). */
  readonly artist: string;
  readonly durationMs: number;
  readonly thumbPath: string | null;
  /** False for a missing song, which the row shows dimmed. */
  readonly hasFile: boolean;
  /** Whether it's explicit, as its file's advisory tag says: the row shows the E badge for it. */
  readonly explicit: ExplicitFlag;
  /** Its album and primary artist, for what its row's swipes offer (Go to Album, Go to Artist). */
  readonly albumId: number;
  readonly artistId: number;
  /** Whether Fix Song can do something for it (Core's `canFixSong`): what its swipe offers. */
  readonly fixable: boolean;
}

/** Where each field Core's order terms name lives. */
const ORDER_COLUMNS: Record<SongOrderField, SQLiteColumn> = {
  titleSort: schema.tracks.titleSort,
  artistSort: schema.artists.sort,
  albumSort: schema.albums.titleSort,
  albumId: schema.tracks.albumId,
  discNumber: schema.tracks.discNumber,
  trackNumber: schema.tracks.trackNumber,
  addedAt: schema.tracks.addedAt,
  path: schema.tracks.path,
  id: schema.tracks.id,
};

/** One minute, in ms. */
const MINUTE = 60_000;

/** A null as the term reads it: numbers inline (an integer, as the column holds), text bound. */
const orNull = (column: SQLiteColumn, nullAs: number | string): SQL =>
  typeof nullAs === "number"
    ? sql`coalesce(${column}, ${sql.raw(String(Math.trunc(nullAs)))})`
    : sql`coalesce(${column}, ${nullAs})`;

/** [sort]'s `ORDER BY` (Core's `songOrderTerms`). */
const orderBy = (sort: LibrarySongSort): SQL[] =>
  songOrderTerms(sort).map(({ field, descending, nullAs }) => {
    const column = ORDER_COLUMNS[field];
    const value = nullAs === undefined ? column : orNull(column, nullAs);
    return descending ? desc(value) : asc(value);
  });

// Negative one-based positions encode missing files, including the very first row.
// Keep only the map in these closures, never the concatenated rows or split fields.
const songMembership = (places: ReadonlyMap<number, number>) => ({
  positions: {
    get(id: number) {
      const place = places.get(id);
      return place !== undefined && place < 0 ? -place - 1 : place;
    },
  },
  missing: {
    has: (id: number) => (places.get(id) ?? 0) < 0,
  },
});

/**
 * The whole Songs list in [sort]'s order (the order `sortSongs` gives, ending
 * on the id), each row reduced to its id, whether it has a file and what the
 * spine files it under (a letter, or a date sort's time in minutes). Read as one string ("12:a,-7:b,…": a missing song's id negated) so
 * that 10,000 songs cross into JavaScript as one value, not 10,000 row objects.
 * `group_concat(… ORDER BY …)` needs SQLite 3.44 (expo-sqlite bundles 3.53).
 */
export const selectSongOrder = (db: LibraryDatabase, sort: LibrarySongSort): SongOrder => {
  const { tracks, artists, albums } = schema;
  const spineField = songSpineField(sort);
  const dated = songSortHasDates(sort);
  const signedId = sql`CASE WHEN ${tracks.path} IS NULL THEN -${tracks.id} ELSE ${tracks.id} END`;
  // The spine reads only a key's first character (Core's `indexLetter`), and a time only by its
  // month, which a minute tells with 5 digits fewer a row.
  const filed = dated
    ? sql`(${tracks.addedAt} / ${sql.raw(String(MINUTE))})`
    : spineField && sql`substr(${ORDER_COLUMNS[spineField]}, 1, 1)`;
  const row = filed === undefined ? signedId : sql`${signedId} || ':' || ${filed}`;
  const { rows } = db.get<{ rows: string | null }>(
    sql`SELECT group_concat(${row}, ',' ORDER BY ${sql.join(orderBy(sort), sql`, `)}) AS rows
      FROM ${tracks}
      JOIN ${artists} ON ${tracks.artistId} = ${artists.id}
      JOIN ${albums} ON ${tracks.albumId} = ${albums.id}`,
  )!;
  const parts = rows === null ? [] : rows.split(",");
  const ids: number[] = Array.from({ length: parts.length });
  const places: string[] = filed === undefined ? [] : Array.from({ length: parts.length });
  const missing: number[] = [];
  const positions = new Map<number, number>();
  parts.forEach((part, index) => {
    const colon = filed === undefined ? part.length : part.indexOf(":");
    const id = Number(part.slice(0, colon));
    ids[index] = Math.abs(id);
    positions.set(ids[index]!, id < 0 ? -index - 1 : index);
    if (id < 0) missing.push(-id);
    if (filed !== undefined) places[index] = part.slice(colon + 1);
  });
  const spine = dated
    ? dateSpineEntries(places.map((minutes) => Number(minutes) * MINUTE))
    : spineEntries(places);
  if (!ids.length || positions.size !== ids.length) return { ids, spine, missing };
  return { ids, spine, missing, index: { ids, ...songMembership(positions) } };
};

/** Each of [ids] that is in the Library, keyed by id, as [read] reads a statement's worth. */
const byIds = <R extends { readonly id: number }>(
  ids: readonly number[],
  read: (some: number[]) => readonly R[],
): R[] => {
  const found = new Map<number, R>();
  for (const some of chunks(ids)) for (const row of read(some)) found.set(row.id, row);
  return ids.flatMap((id) => {
    const row = found.get(id);
    return row === undefined ? [] : [row];
  });
};

/** What a row's summary is read from: its columns, and what Fix Song looks at. */
export interface SongSummaryColumns extends Omit<SongSummary, "hasFile" | "fixable"> {
  readonly path: string | null;
  readonly hasLyrics: boolean;
  readonly genre: string | null;
  readonly trackNumber: number | null;
  readonly year: number | null;
  /** Core's `IndexedTags.albumless` (`albumlessSql`). */
  readonly albumless: "song" | "video" | null;
}

/** A row's summary from its columns (a genre's first page reads them too, #601). */
export const toSongSummary = ({
  path,
  hasLyrics,
  genre,
  trackNumber,
  year,
  albumless,
  ...row
}: SongSummaryColumns): SongSummary => ({
  ...row,
  hasFile: path !== null,
  fixable: canFixSong({
    path,
    hasLyrics,
    genre,
    trackNumber,
    year,
    explicit: row.explicit,
    thumbPath: row.thumbPath,
    albumless,
  }),
});

/** What the rows of [ids] show, in that order; ids no longer in the Library are left out. */
export const selectSongSummaries = (
  db: LibraryDatabase,
  ids: readonly number[],
): readonly SongSummary[] => {
  const { tracks, artwork } = schema;
  return byIds(ids, (some) =>
    db
      .select({
        id: tracks.id,
        title: tracks.title,
        artist: tracks.artistCredit,
        durationMs: tracks.durationMs,
        thumbPath: artwork.thumbPath,
        path: tracks.path,
        explicit: tracks.explicit,
        albumId: tracks.albumId,
        artistId: tracks.artistId,
        hasLyrics: tracks.hasLyrics,
        genre: trackGenre,
        trackNumber: tracks.trackNumber,
        year: tracks.year,
        albumless: trackAlbumless,
      })
      .from(tracks)
      .leftJoin(artwork, eq(tracks.artworkHash, artwork.hash))
      .where(inArray(tracks.id, some))
      .all()
      .map(toSongSummary),
  );
};

/**
 * The full song rows of [ids], missing songs included, in that order (what
 * a menu, a selection or a play acts on); ids no longer in the Library are left out.
 */
export const selectSongsWithIds = (db: LibraryDatabase, ids: readonly number[]) =>
  byIds(ids, (some) => trackQuery(db).where(inArray(schema.tracks.id, some)).all());

/** An album's song count, and its song when it holds one (Core's `homeCardsShown`). */
export interface AlbumSongCount {
  readonly songCount: number;
  readonly song: TrackRow | undefined;
}

/**
 * Each of [albumIds] still in the Library, keyed by id: how many songs it
 * holds, missing songs included, and the full song row of an album holding
 * one, which Home shows as that song (#1637).
 */
export const selectAlbumSongCounts = (
  db: LibraryDatabase,
  albumIds: readonly number[],
): ReadonlyMap<number, AlbumSongCount> => {
  const { tracks } = schema;
  const counted = chunks([...new Set(albumIds)]).flatMap((some) =>
    db
      .select({
        albumId: tracks.albumId,
        songCount: sql<number>`count(${tracks.id})`,
        onlyId: sql<number>`min(${tracks.id})`,
      })
      .from(tracks)
      .where(inArray(tracks.albumId, some))
      .groupBy(tracks.albumId)
      .all(),
  );
  const songs = new Map(
    selectSongsWithIds(
      db,
      counted.flatMap((album) => (album.songCount === 1 ? [album.onlyId] : [])),
    ).map((song) => [song.albumId, song]),
  );
  return new Map(
    counted.map(({ albumId, songCount }) => [
      albumId,
      { songCount, song: songCount === 1 ? songs.get(albumId) : undefined },
    ]),
  );
};

/** Downloaded Library copies of [videoIds], by video id, read in one bounded query. */
export const selectSongsWithVideos = (db: LibraryDatabase, videoIds: readonly string[]) => {
  const wanted = [...new Set(videoIds)];
  if (wanted.length === 0) return new Map();
  const rows = db.all<{ readonly id: number; readonly videoId: string }>(sql`
    SELECT id, video_id AS videoId FROM tracks
    WHERE video_id IN (SELECT value FROM json_each(${JSON.stringify(wanted)}))
      AND ${isNotNull(schema.tracks.path)}`);
  const songs = new Map(
    selectSongsWithIds(
      db,
      rows.map((row) => row.id),
    ).map((song) => [song.id, song]),
  );
  return new Map(
    rows.flatMap(({ id, videoId }) => {
      const song = songs.get(id);
      return song === undefined ? [] : [[videoId, song] as const];
    }),
  );
};

/** What a song's find text is read from, its album joined. */
export const songFindColumns = {
  id: schema.tracks.id,
  title: schema.tracks.title,
  artist: schema.tracks.artistCredit,
  album: schema.albums.title,
};

/** What finds a stretch of songs. */
export interface FindTextsSlice {
  /** Each song's title, artist credit and album, by Track id. */
  readonly texts: readonly (readonly [number, PlaylistFindText])[];
  /** The Track id the next stretch goes on from, or null after the last song. */
  readonly next: number | null;
}

/** The slice of at most [limit] songs that [rows] of `songFindColumns` make. */
export const findTextsSlice = (
  rows: readonly (PlaylistFindText & { readonly id: number })[],
  limit: number,
): FindTextsSlice => ({
  texts: rows.map(({ id, ...text }) => [id, text]),
  next: rows.length < limit ? null : rows.at(-1)!.id,
});

/** Songs each read of find texts takes: a few milliseconds, then a turn back. */
export const FIND_SLICE = 500;

/**
 * What finds the next [limit] songs of the Library after the song [after] (from the first without
 * one), missing songs included: title, artist credit and album (Find in Songs, #530). Read only
 * once the field is used, so opening Songs still reads no row's details.
 */
export const selectSongFindTexts = (
  db: LibraryDatabase,
  after: number | null,
  limit: number = FIND_SLICE,
): FindTextsSlice => {
  const { tracks, albums } = schema;
  const rows = db
    .select(songFindColumns)
    .from(tracks)
    .innerJoin(albums, eq(tracks.albumId, albums.id))
    .where(after === null ? undefined : gt(tracks.id, after))
    .orderBy(asc(tracks.id))
    .limit(limit)
    .all();
  return findTextsSlice(rows, limit);
};
