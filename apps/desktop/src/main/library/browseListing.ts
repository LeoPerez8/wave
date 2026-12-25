/**
 * How the Library's lists read their rows: each scope's SQL source and order, and rows by id.
 * Browse and search both read rows through it.
 */
import { asc, desc, sql, type SQL } from "drizzle-orm";
import type { LibraryDatabase } from "@wave/client/db/database";
import {
  catalogueOf,
  defaultSongSort,
  hasFindQuery,
  renamedGenreKeys,
  shownGenre,
  type AppLanguage,
  type SongSort,
} from "@wave/core";
import { isGenreFamilyId, type BrowseRow, type BrowseScope } from "../../shared/browse.ts";
import { readBrowseSort, songBrowseOrder } from "./browseSort.ts";
import { genreLookup } from "./genreFamilies.ts";

const SONGS = sql`SELECT t.id, t.title, t.artist_credit AS artist, a.title AS album,
  t.artwork_hash AS artworkHash, t.duration_ms AS durationMs, 1 AS count,
  t.year, g.name AS genre, t.track_number AS trackNumber, t.path,
  EXISTS(SELECT 1 FROM favorites f WHERE f.track_id=t.id AND f.deleted=0) AS favorite,
  t.title_sort AS sort, p.sort AS artistSort, a.title_sort AS albumSort, t.added_at AS addedAt,
  t.disc_number AS disc, t.album_id AS albumId, t.release_date AS releaseDate
  FROM tracks t JOIN artists p ON p.id=t.artist_id JOIN albums a ON a.id=t.album_id LEFT JOIN genres g ON g.id=t.genre_id`;

/** What [scope]'s Find field finds by, when it has anything to find by. */
export const findOf = (scope: BrowseScope): string | undefined =>
  scope.find !== undefined && hasFindQuery(scope.find) ? scope.find : undefined;

/**
 * [scope]'s rows and their order; with a Find, only the rows it finds (`wave_finds`, over each
 * row's title, artist and album: a list of lists names its rows in `title`).
 */
export const listing = (
  db: LibraryDatabase,
  scope: BrowseScope,
  sort?: SongSort,
): { source: SQL; order: SQL } => {
  const listed = wholeListing(db, scope, sort);
  const find = findOf(scope);
  return find === undefined
    ? listed
    : {
        source: sql`SELECT * FROM (${listed.source}) WHERE wave_finds(${find}, title, artist, album)`,
        order: listed.order,
      };
};

/**
 * The Library's genres as rows, named as the list shows them in [language] (Core's `shownGenre`).
 * `genrePage` lists them: here are the ones asked for by id.
 */
export const genresSource = (language: AppLanguage = "en"): SQL => {
  const strings = catalogueOf(language, "desktop");
  // One this language names as it is stored stays as written.
  const shown = renamedGenreKeys().flatMap((key) => {
    const { name } = shownGenre({ name: key, sort: key }, strings);
    return name === key ? [] : [sql`WHEN ${key} THEN ${name}`];
  });
  // `genre_order` holds the songs a genre lists, those that have it beside their own too (#2813).
  return sql`SELECT g.id, CASE g.key ${sql.join(shown, sql` `)} ELSE g.name END AS title,
    '' AS artist, '' AS album, min(t.artwork_hash) AS artworkHash,
    sum(t.duration_ms) AS durationMs, count(t.id) AS count
    FROM genres g JOIN genre_order o ON o.genre_id=g.id JOIN tracks t ON t.id=o.id GROUP BY g.id`;
};

/** The songs [genreIds] list, one in two of them once. */
const genreSongsSource = (genreIds: readonly number[]): SQL =>
  sql`SELECT songs.* FROM (${SONGS}) songs WHERE songs.id IN (
    SELECT o.id FROM genre_order o WHERE o.genre_id IN (${sql.join(
      genreIds.map((id) => sql`${id}`),
      sql`, `,
    )}))`;

/** The songs [genreIds] list as rows, each once, in the order a genre's page has. */
export const genreSongRows = (db: LibraryDatabase, genreIds: readonly number[]): BrowseRow[] => {
  const order = songBrowseOrder(readBrowseSort(db, "genre") ?? defaultSongSort("genre"));
  return db
    .all<BrowseRow>(sql`SELECT * FROM (${genreSongsSource(genreIds)}) ORDER BY ${order}`)
    .map(row);
};

const wholeListing = (
  db: LibraryDatabase,
  scope: BrowseScope,
  sort: SongSort | undefined,
): { source: SQL; order: SQL } => {
  const name = sort?.descending ? desc(sql`sort`) : asc(sql`sort`);
  const order = sql`${name}, id`;
  switch (scope.kind) {
    case "albums":
      return {
        source: sql`SELECT a.id, a.title, a.album_artist_credit AS artist,
      '' AS album, a.title_sort AS sort, ar.sort AS artistSort, a.artwork_hash AS artworkHash, coalesce(sum(t.duration_ms),0) AS durationMs,
      count(t.id) AS count, a.year,
      (SELECT g.name FROM tracks gt JOIN genres g ON g.id=gt.genre_id WHERE gt.album_id=a.id GROUP BY g.id ORDER BY count(*) DESC, g.sort LIMIT 1) AS genre
      FROM albums a JOIN tracks t ON t.album_id=a.id JOIN artists ar ON ar.id=a.album_artist_id
      GROUP BY a.id`,
        order: sql`${name}, artistSort, id`,
      };
    case "artists":
      return {
        source: sql`SELECT a.id, a.name AS title, '' AS artist, '' AS album,
      a.artwork_hash AS artworkHash, coalesce(sum(t.duration_ms),0) AS durationMs,
      count(t.id) AS count, a.sort FROM artists a JOIN track_artists ta ON ta.artist_id=a.id
      JOIN tracks t ON t.id=ta.track_id GROUP BY a.id`,
        order,
      };
    case "genres":
      throw new Error("Genres are listed by genrePage");
    case "playlists":
      return {
        source: sql`SELECT p.id, p.name AS title, wave_sort_key(p.name) AS sort, '' AS artist, '' AS album,
      p.image_thumb_path AS imageKey,
      EXISTS(SELECT 1 FROM collaborations c WHERE c.playlist_sync_id=p.sync_id) AS collaborative,
      (SELECT t.artwork_hash FROM playlist_items i JOIN tracks t ON t.id=i.track_id
        WHERE i.playlist_id=p.id AND i.deleted=0 AND t.artwork_hash IS NOT NULL ORDER BY i.order_key LIMIT 1) AS artworkHash,
      coalesce(sum(t.duration_ms),0) AS durationMs, count(i.id) AS count FROM playlists p
      LEFT JOIN playlist_items i ON i.playlist_id=p.id AND i.deleted=0
      LEFT JOIN tracks t ON t.id=i.track_id WHERE p.deleted=0 GROUP BY p.id`,
        order,
      };
    case "album":
      return {
        source: sql`${SONGS} WHERE t.album_id=${scope.id}`,
        order: sql`coalesce(disc,1), coalesce(trackNumber,9007199254740991), sort, coalesce(path,''), id`,
      };
    case "artist":
      return {
        // Read once: a lookup per song goes through every song of the artist each time.
        source: sql`${SONGS} WHERE t.id IN (SELECT track_id FROM track_artists WHERE artist_id=${scope.id})`,
        order: songBrowseOrder(sort ?? defaultSongSort("artist")),
      };
    case "genre":
      return {
        source: genreSongsSource(genreLookup(db).genreIds(scope.id!)),
        order: songBrowseOrder(sort ?? defaultSongSort("genre")),
      };
    case "playlist":
      return {
        source: sql`SELECT songs.*, i.order_key AS position, i.added_at AS entryAddedAt FROM (${SONGS}) songs
      JOIN playlist_items i ON i.track_id=songs.id WHERE i.playlist_id=${scope.id} AND i.deleted=0`,
        order: sql`position, id`,
      };
    case "favorites":
      return {
        // A starred song once, by its first Library file (`stars.ts`).
        source: sql`SELECT songs.*, f.added_at AS starredAt FROM (${SONGS}) songs
          JOIN favorites f ON f.track_id=songs.id WHERE f.deleted=0 AND NOT EXISTS (
            SELECT 1 FROM song_files o JOIN tracks ot ON ot.id=o.track_id
            WHERE o.song_id=f.song_id AND o.track_id<f.track_id)`,
        order: songBrowseOrder(sort ?? defaultSongSort("favorites")),
      };
    case "songs":
      return {
        source: SONGS,
        order: songBrowseOrder(sort ?? defaultSongSort("songs")),
      };
    default:
      return { source: SONGS, order: sql`sort, artistSort, coalesce(path,''), id` };
  }
};

export const row = (value: Partial<BrowseRow> & Pick<BrowseRow, "id" | "title">): BrowseRow => ({
  artist: "",
  album: "",
  artworkHash: null,
  durationMs: 0,
  count: 0,
  year: null,
  genre: null,
  trackNumber: null,
  path: null,
  unavailable: false,
  ...value,
  favorite: Boolean(value.favorite),
  // SQLite answers 0 or 1; only a playlist's row has it.
  ...(value.collaborative === undefined ? {} : { collaborative: Boolean(value.collaborative) }),
});

/** [source]'s rows [ids], in the order given; an id it lacks is left out. */
export const rowsById = (db: LibraryDatabase, source: SQL, ids: readonly number[]): BrowseRow[] => {
  if (ids.length === 0) return [];
  const found = new Map<number, BrowseRow>();
  // SQLite takes a bounded number of values per statement; a whole Library's Play reads them all.
  for (let at = 0; at < ids.length; at += 1000)
    for (const value of db.all<BrowseRow>(
      sql`SELECT * FROM (${source}) WHERE id IN (${sql.join(
        ids.slice(at, at + 1000).map((id) => sql`${id}`),
        sql`, `,
      )})`,
    ))
      found.set(value.id, row(value));
  return ids.flatMap((id) => found.get(id) ?? []);
};

/** The songs [ids] as rows, in the order given; an id with no song is left out. */
export const browseSongs = (db: LibraryDatabase, ids: readonly number[]): BrowseRow[] =>
  rowsById(db, SONGS, ids);

/** The songs [ids] as lists show them, by Track id: a list mixing them with streams picks from it. */
export const browseSongsById = (
  db: LibraryDatabase,
  ids: readonly number[],
): ReadonlyMap<number, BrowseRow> => new Map(browseSongs(db, ids).map((row) => [row.id, row]));

/**
 * The albums, artists, playlists or genres [ids] as their lists show them, in the order given; a
 * genre family among the genres too.
 */
export const browseRows = (
  db: LibraryDatabase,
  kind: "albums" | "artists" | "playlists" | "genres",
  ids: readonly number[],
): BrowseRow[] => {
  const stored = rowsById(
    db,
    kind === "genres" ? genresSource() : listing(db, { kind }).source,
    ids.filter((id) => id > 0),
  );
  if (kind !== "genres" || !ids.some(isGenreFamilyId)) return stored;
  const { family } = genreLookup(db);
  const byId = new Map(stored.map((found) => [found.id, found]));
  return ids.flatMap((id) => {
    if (!isGenreFamilyId(id)) return byId.get(id) ?? [];
    const found = family(id);
    return found === undefined ? [] : [row({ id, title: found.name, count: found.trackCount })];
  });
};
