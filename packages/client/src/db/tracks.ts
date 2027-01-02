/**
 * The track rows every song list reads (a `SongRow`). Kept free of Expo so
 * the store tests run them against a real SQLite (`testDatabase.ts`).
 */
import {
  NOISE_FAMILY,
  UNKNOWN_ALBUM,
  identityKey,
  leavingSongEntry,
  readStoredGenres,
  writePlaylistEntrySong,
} from "@wave/core";
import { and, asc, eq, inArray, isNotNull, ne, sql, type SQL } from "drizzle-orm";

import { chunks } from "./chunks.ts";
import { forgetTrackGenreCopies } from "./genreClassifications.ts";
import type { LibraryDatabase } from "./database.ts";
import { decodedValues } from "./offThreadReads.ts";
import { leavingSong, leavingSongColumns } from "./leavingSong.ts";
import { storedMatchTitle } from "./playlistMatchTitles.ts";
import * as schema from "./schema.ts";
import { keepLeavingCredits, linkFileSongs, unlinkedTracks } from "./songs.ts";

/** The ids in a `group_concat` of them ("3,7"), in order; none for null. */
export const idList = (value: unknown): number[] =>
  typeof value === "string" && value !== "" ? value.split(",").map(Number) : [];

/**
 * Every artist a track's credit names, primary first: the ids Go to Artist
 * can open (`SongRow.artistIds`).
 */
export const trackArtistIds = sql<readonly number[]>`(
  SELECT group_concat(artist_id) FROM (
    SELECT artist_id FROM track_artists
    WHERE track_artists.track_id = ${schema.tracks.id} ORDER BY position))`.mapWith(idList);

/** Every artist an album's album artist credit names, primary first (`AlbumRow.albumArtistIds`). */
export const albumArtistIds = sql<readonly number[]>`(
  SELECT group_concat(artist_id) FROM (
    SELECT artist_id FROM album_artists
    WHERE album_artists.album_id = ${schema.albums.id} ORDER BY position))`.mapWith(idList);

/**
 * Tracks with a file. A missing song (a Track the Wave account has and this
 * phone has no file for: `path` null) shows in the Library's lists, but
 * can't be played from a file, so what plays or reads files reads only
 * these: the queue and Android Auto (`TrackScope` "files"), and the scan's,
 * imports' and lookups' queries (`filePath` where `hasFile`).
 */
export const hasFile = isNotNull(schema.tracks.path);

/** A join's [on] condition, for joining `tracks`: only tracks with a file (`hasFile`). */
export const withFile = (on: SQL): SQL => and(on, hasFile) ?? on;

/** A track's file, for queries that read only tracks with one (`hasFile`, `withFile`). */
export const filePath = sql<string>`${schema.tracks.path}`;

/**
 * Which Tracks a read sees: the Library's (every song, missing songs
 * included, as its lists show them) or only those with a file (what plays:
 * the queue, Android Auto).
 */
export type TrackScope = "library" | "files";

/** A join's [on] condition for joining `tracks` in [scope]. */
export const inScope = (on: SQL, scope: TrackScope): SQL => (scope === "files" ? withFile(on) : on);

/** A track's genre; null without one. */
export const trackGenre = sql<string | null>`(
  SELECT name FROM genres WHERE genres.id = ${schema.tracks.genreId})`;

/**
 * Whether a track has no album, as Core's `IndexedTags.albumless` says it, for SQL with
 * [albumTitle] its album's title and [track] the tracks table's name: `video` for a music video
 * Wave downloaded as a song (a YouTube Music video) whose album Deezer wasn't asked about yet or
 * failed to answer, `song` for any other without an album, NULL with one (#1952).
 */
export const albumlessSql = (albumTitle: string, track: string): string =>
  `CASE WHEN ${albumTitle} = '${UNKNOWN_ALBUM}' THEN CASE WHEN ${track}."video_id" IS NOT NULL ` +
  `AND ${track}."video_album_lookup" IS NULL THEN 'video' ELSE 'song' END END`;

/** [albumlessSql] for a read without the albums table joined. */
export const trackAlbumless = sql.raw(
  albumlessSql(
    `(SELECT title FROM "albums" WHERE "albums"."id" = "tracks"."album_id")`,
    `"tracks"`,
  ),
) as SQL<"song" | "video" | null>;

/** What every track list shows (a `SongRow`), plus what orders albums. Join `tracks` `inScope`. */
export const songColumns = {
  id: schema.tracks.id,
  /** Null for a missing song. */
  path: schema.tracks.path,
  title: schema.tracks.title,
  artist: schema.tracks.artistCredit,
  album: schema.albums.title,
  durationMs: schema.tracks.durationMs,
  thumbPath: schema.artwork.thumbPath,
  artworkPath: schema.artwork.path,
  titleSort: schema.tracks.titleSort,
  artistSort: schema.artists.sort,
  albumSort: schema.albums.titleSort,
  addedAt: schema.tracks.addedAt,
  albumId: schema.tracks.albumId,
  artistId: schema.tracks.artistId,
  artistIds: trackArtistIds,
  discNumber: schema.tracks.discNumber,
  trackNumber: schema.tracks.trackNumber,
  releaseDate: schema.tracks.releaseDate,
  year: schema.tracks.year,
  genre: trackGenre,
  hasLyrics: schema.tracks.hasLyrics,
  explicit: schema.tracks.explicit,
  albumless: sql.raw(albumlessSql(`"albums"."title"`, `"tracks"`)) as SQL<"song" | "video" | null>,
};

/** Once at party start, without artist joins, credit splits or other Library row details. */
export const selectPartyFiles = (db: LibraryDatabase) => {
  const { tracks, albums, artwork } = schema;
  return db
    .select({
      id: tracks.id,
      path: filePath,
      title: tracks.title,
      artist: tracks.artistCredit,
      album: albums.title,
      durationMs: tracks.durationMs,
      explicit: tracks.explicit,
      thumbPath: artwork.thumbPath,
    })
    .from(tracks)
    .innerJoin(albums, eq(tracks.albumId, albums.id))
    .leftJoin(artwork, eq(tracks.artworkHash, artwork.hash))
    .where(hasFile)
    .all();
};

/** The Tracks in [scope], with their `songColumns`. */
export const trackQuery = (db: LibraryDatabase, scope: TrackScope = "library") => {
  const { tracks, artists, albums, artwork } = schema;
  return (
    db
      .select(songColumns)
      .from(tracks)
      // In the join, so that callers' own `where` keeps it.
      .innerJoin(artists, inScope(eq(tracks.artistId, artists.id), scope))
      .innerJoin(albums, eq(tracks.albumId, albums.id))
      .leftJoin(artwork, eq(tracks.artworkHash, artwork.hash))
  );
};

/**
 * `trackQuery`'s songs, their ids alone: the same joins, so a `where` that picks a list's
 * songs picks the same ones, without reading their rows (Add to Playlist's marks, #2415).
 */
export const trackIdQuery = (db: LibraryDatabase, scope: TrackScope = "library") => {
  const { tracks, artists, albums } = schema;
  return db
    .select({ id: tracks.id })
    .from(tracks)
    .innerJoin(artists, inScope(eq(tracks.artistId, artists.id), scope))
    .innerJoin(albums, eq(tracks.albumId, albums.id));
};

/** A row of `trackQuery`: a `SongRow` as Drizzle maps `songColumns`. */
export type TrackRow = ReturnType<ReturnType<typeof trackQuery>["all"]>[number];

/**
 * `trackQuery`'s select list and joins as one raw statement, for the reads of
 * every song at once (#1589): Drizzle maps each of a row's 22 fields through
 * its column, about 0.17 ms a row on the weak phone, where `songRow` builds
 * the row from its values in one go. The columns are `songColumns`' in their
 * order; `songRows.test.ts` checks every field against `trackQuery`'s.
 */
const SONG_SELECT = `SELECT "tracks"."id", "tracks"."path", "tracks"."title",
  "tracks"."artist_credit", "albums"."title", "tracks"."duration_ms",
  "artwork"."thumb_path", "artwork"."path", "tracks"."title_sort", "artists"."sort",
  "albums"."title_sort", "tracks"."added_at", "tracks"."album_id", "tracks"."artist_id",
  (SELECT group_concat(artist_id) FROM (
    SELECT artist_id FROM track_artists
    WHERE track_artists.track_id = "tracks"."id" ORDER BY position)),
  "tracks"."disc_number", "tracks"."track_number", "tracks"."release_date", "tracks"."year",
  (SELECT name FROM genres WHERE genres.id = "tracks"."genre_id"),
  "tracks"."has_lyrics", "tracks"."explicit", ${albumlessSql(`"albums"."title"`, `"tracks"`)}
FROM "tracks"`;
const SONG_JOINS = `INNER JOIN "albums" ON "tracks"."album_id" = "albums"."id"
  LEFT JOIN "artwork" ON "tracks"."artwork_hash" = "artwork"."hash"`;
/** The statement's head in each scope, made once: a read only adds its `WHERE` and order. */
const songFrom: Readonly<Record<TrackScope, SQL>> = {
  library: sql.raw(`${SONG_SELECT}
  INNER JOIN "artists" ON "tracks"."artist_id" = "artists"."id"
  ${SONG_JOINS}`),
  files: sql.raw(`${SONG_SELECT}
  INNER JOIN "artists" ON ("tracks"."artist_id" = "artists"."id" AND "tracks"."path" IS NOT NULL)
  ${SONG_JOINS}`),
};

/** The common prefix of songColumns, also selected by playlistTrackQuery. */
export const trackFields = (row: readonly unknown[]): Omit<TrackRow, "albumless"> => ({
  id: row[0] as number,
  path: row[1] as string | null,
  title: row[2] as string,
  artist: row[3] as string,
  album: row[4] as string,
  durationMs: row[5] as number,
  thumbPath: row[6] as string | null,
  artworkPath: row[7] as string | null,
  titleSort: row[8] as string,
  artistSort: row[9] as string,
  albumSort: row[10] as string,
  addedAt: row[11] as number,
  albumId: row[12] as number,
  artistId: row[13] as number,
  artistIds: idList(row[14]),
  discNumber: row[15] as number | null,
  trackNumber: row[16] as number | null,
  releaseDate: row[17] as string | null,
  year: row[18] as number | null,
  genre: row[19] as string | null,
  // As Drizzle's boolean column reads it.
  hasLyrics: Number(row[20]) === 1,
  explicit: row[21] as TrackRow["explicit"],
});

/** Playlists omit albumless and put their item id in this last column instead. */
const songRow = (row: readonly unknown[]): TrackRow => {
  const track = trackFields(row) as TrackRow;
  track.albumless = row[22] as TrackRow["albumless"];
  return track;
};

/**
 * The Tracks in [scope] that [rest] picks (its `WHERE`, order and limit, in
 * raw SQL over the `tracks`, `artists` and `albums` tables), as `trackQuery`
 * gives them: one raw statement whose rows are decoded once, off the JS thread
 * in steps when replayed (`decodedValues`).
 */
export const songRows = (db: LibraryDatabase, scope: TrackScope, rest: SQL): TrackRow[] =>
  decodedValues(db, sql`${songFrom[scope]} ${rest}`, songRow);

/** `BY_TITLE` in raw SQL, for `songRows`. */
export const BY_TITLE_SQL = sql.raw(
  `ORDER BY "tracks"."title_sort", "artists"."sort", "tracks"."path", "tracks"."id"`,
);

/**
 * The songs with these ids that can play (those with a file: a queue's), in
 * no particular order; ids no longer in the Library, or missing songs, are left out.
 */
export const selectPlayableSongs = (db: LibraryDatabase, ids: readonly number[]): TrackRow[] =>
  ids.length === 0
    ? []
    : songRows(
        db,
        "files",
        sql`WHERE "tracks"."id" IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`,
      );

/** The Library's songs with these ids, missing songs included, in no particular order. */
export const selectLibrarySongs = (db: LibraryDatabase, ids: readonly number[]): TrackRow[] =>
  ids.length === 0
    ? []
    : songRows(
        db,
        "library",
        sql`WHERE "tracks"."id" IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`,
      );

/** The names of the artists each of the songs [ids] credits, primary first, by song id. */
export const selectSongArtists = (
  db: LibraryDatabase,
  ids: readonly number[],
): Map<number, string[]> => {
  if (ids.length === 0) return new Map();
  const songs = new Map<number, string[]>();
  const rows = db.all<{ id: number; name: string | null }>(sql`
    SELECT t.id, a.name FROM tracks t
    LEFT JOIN track_artists ta ON ta.track_id = t.id LEFT JOIN artists a ON a.id = ta.artist_id
    WHERE t.id IN (SELECT value FROM json_each(${JSON.stringify(ids)})) ORDER BY ta.position`);
  for (const { id, name } of rows)
    songs.set(id, [...(songs.get(id) ?? []), ...(name === null ? [] : [name])]);
  return songs;
};

/**
 * The YouTube video id each of the songs [ids] was downloaded from, by song
 * id; songs without one (files from elsewhere) are left out.
 */
export const selectVideoIds = (db: LibraryDatabase, ids: readonly number[]): Map<number, string> =>
  new Map(
    chunks(ids).flatMap((some) =>
      db
        .select({ id: schema.tracks.id, videoId: schema.tracks.videoId })
        .from(schema.tracks)
        .where(and(inArray(schema.tracks.id, some), isNotNull(schema.tracks.videoId)))
        .all()
        .flatMap(({ id, videoId }) => (videoId === null ? [] : [[id, videoId] as const])),
    ),
  );

/**
 * The recording key of each of the songs [ids] (Core's `recordingKey`), by song id; songs not
 * keyed yet are left out. A song taken out of a smart playlist goes by it (Core's `smartTakenOut`).
 */
export const selectRecordingKeys = (
  db: LibraryDatabase,
  ids: readonly number[],
): Map<number, string> =>
  new Map(
    chunks(ids).flatMap((some) =>
      db
        .select({ id: schema.tracks.id, key: schema.tracks.recordingKey })
        .from(schema.tracks)
        .where(and(inArray(schema.tracks.id, some), isNotNull(schema.tracks.recordingKey)))
        .all()
        .flatMap(({ id, key }) => (key === null ? [] : [[id, key] as const])),
    ),
  );

/**
 * The Library's song of each of the recording keys [keys] (Core's
 * `recordingKey`), by key: one with a file on this phone ([playable]) before
 * a missing one; keys the Library lacks are left out. Another account's
 * orbit names its songs by these keys.
 */
export const selectRecordingTracks = (
  db: LibraryDatabase,
  keys: readonly string[],
): Map<string, { readonly id: number; readonly playable: boolean }> => {
  const found = new Map<string, { readonly id: number; readonly playable: boolean }>();
  for (const some of chunks(keys))
    for (const { id, key, path } of db
      .select({
        id: schema.tracks.id,
        key: sql<string>`${schema.tracks.recordingKey}`,
        path: schema.tracks.path,
      })
      .from(schema.tracks)
      .where(inArray(schema.tracks.recordingKey, some))
      .orderBy(asc(schema.tracks.id))
      .all()) {
      const known = found.get(key);
      if (known === undefined || (path !== null && !known.playable))
        found.set(key, { id, playable: path !== null });
    }
  return found;
};

/**
 * What the account's public orbit names each of the songs [ids] by (Core's
 * `PublicOrbitTrack`): its stored recording key, its video and its album's
 * artist credit, by song id; songs not in the Library are left out.
 */
export const selectOrbitTracks = (
  db: LibraryDatabase,
  ids: readonly number[],
): Map<
  number,
  {
    readonly recordingKey: string | null;
    readonly videoId: string | null;
    readonly albumArtist: string;
  }
> =>
  ids.length === 0
    ? new Map()
    : new Map(
        decodedValues(
          db,
          sql`
    SELECT tracks.id, tracks.recording_key, tracks.video_id, albums.album_artist_credit
    FROM tracks JOIN albums ON albums.id = tracks.album_id
    WHERE tracks.id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`,
          orbitTrack,
        ),
      );

const orbitTrack = (row: readonly unknown[]) =>
  [
    row[0] as number,
    {
      recordingKey: row[1] as string | null,
      videoId: row[2] as string | null,
      albumArtist: row[3] as string,
    },
  ] as const;

/**
 * The song with a file on this phone that was downloaded from the YouTube
 * video [videoId] (an opened song link's Library copy), or null.
 */
export const selectSongWithVideo = (db: LibraryDatabase, videoId: string): number | null =>
  db
    .select({ id: schema.tracks.id })
    .from(schema.tracks)
    .where(and(eq(schema.tracks.videoId, videoId), isNotNull(schema.tracks.path)))
    .limit(1)
    .get()?.id ?? null;

/** A song whose genre tag has several values, with each of them. */
export interface SongGenres {
  readonly id: number;
  readonly genres: readonly string[];
}

/** [row]'s genre values, or nothing when its stored values can't be read (`readStoredGenres`). */
export const songGenresOf = (row: {
  readonly id: number;
  readonly genres: string | null;
}): SongGenres[] => {
  const genres = readStoredGenres(row.genres);
  return genres.length === 0 ? [] : [{ id: row.id, genres }];
};

/**
 * The songs whose genre tag has several values, with every value (the first
 * is the genre the Library files them under): what Genre mixes count. A
 * song whose stored values can't be read (`readStoredGenres`) is left out.
 */
export const selectSongGenres = (db: LibraryDatabase): SongGenres[] =>
  db
    .select({ id: schema.tracks.id, genres: schema.tracks.genres })
    .from(schema.tracks)
    .where(isNotNull(schema.tracks.genres))
    .orderBy(asc(schema.tracks.id))
    .all()
    .flatMap(songGenresOf);

/** The order of song lists (Songs, an artist's or a genre's songs): by title, then artist. */
export const BY_TITLE = [
  asc(schema.tracks.titleSort),
  asc(schema.artists.sort),
  asc(schema.tracks.path),
  asc(schema.tracks.id),
] as const;

/** What the Library's other songs say of a song's album. */
export interface AlbumMates {
  /** The years of the other songs on it. */
  readonly years: readonly number[];
  /**
   * Whether no other song is on an album of that name, whoever it is filed under: a compilation
   * without an album artist is an album per artist.
   */
  readonly alone: boolean;
}

/** What the Library's other songs say of the album of the song at [path]. */
export const selectAlbumMates = (db: LibraryDatabase, path: string): AlbumMates => {
  const { albums, tracks } = schema;
  const album = db
    .select({
      id: albums.id,
      title: albums.title,
      sort: albums.titleSort,
      compilation: albums.compilation,
    })
    .from(tracks)
    .innerJoin(albums, eq(albums.id, tracks.albumId))
    .where(eq(tracks.path, path))
    .get();
  if (album === undefined) return { years: [], alone: false };
  const others = db
    .selectDistinct({ albumId: tracks.albumId, year: tracks.year })
    .from(albums)
    .innerJoin(tracks, eq(tracks.albumId, albums.id))
    .where(
      and(eq(albums.titleSort, album.sort), eq(albums.title, album.title), ne(tracks.path, path)),
    )
    .all();
  return {
    years: others.flatMap(({ albumId, year }) => (albumId === album.id && year ? [year] : [])),
    alone: others.length === 0 && !album.compilation,
  };
};

/**
 * Notes that Deezer doesn't have the album of the music video downloaded as a song at [path]
 * (Core's `videoAlbumNotFound`): Fix Song asks no more (#1952). Nothing else changes, so lists
 * read it when they next read the song.
 */
export const markVideoAlbumNotFound = (db: LibraryDatabase, path: string): void => {
  db.update(schema.tracks)
    .set({ videoAlbumLookup: "notFound" })
    .where(eq(schema.tracks.path, path))
    .run();
};

/**
 * Every song with what a lyrics and genre lookup sends, its genre, whether it
 * has lyrics, its track number, year, explicit flag and cover's thumbnail
 * (null without a cover), by title: the whole-Library run picks from these
 * (Core's `songsToFix`).
 */
export const selectLibraryLookupSongs = (db: LibraryDatabase) => {
  const { tracks, artists, albums, genres, artwork } = schema;
  return db
    .select({
      id: tracks.id,
      path: filePath,
      videoId: tracks.videoId,
      title: tracks.title,
      artist: tracks.artistCredit,
      album: albums.title,
      durationMs: tracks.durationMs,
      genre: genres.name,
      hasLyrics: tracks.hasLyrics,
      trackNumber: tracks.trackNumber,
      discNumber: tracks.discNumber,
      year: tracks.year,
      explicit: tracks.explicit,
      thumbPath: artwork.thumbPath,
      albumless: sql.raw(albumlessSql(`"albums"."title"`, `"tracks"`)) as SQL<
        "song" | "video" | null
      >,
    })
    .from(tracks)
    .innerJoin(artists, eq(tracks.artistId, artists.id))
    .innerJoin(albums, eq(tracks.albumId, albums.id))
    .leftJoin(genres, eq(tracks.genreId, genres.id))
    .leftJoin(artwork, eq(tracks.artworkHash, artwork.hash))
    .where(hasFile)
    .orderBy(...BY_TITLE)
    .all();
};

/** Song [id]'s file with its bitrate and size (Core's `songFileLines`); null without one. */
export const selectSongFile = (db: LibraryDatabase, id: number) =>
  db
    .select({
      path: filePath,
      bitrateKbps: schema.tracks.bitrateKbps,
      sizeBytes: schema.tracks.sizeBytes,
    })
    .from(schema.tracks)
    .where(and(eq(schema.tracks.id, id), hasFile))
    .get() ?? null;

/**
 * Every Library file as Library health counts it (Core's `libraryHealth`): what Fix Songs reads
 * (`selectLibraryLookupSongs`) plus its Track, album, recording key, bitrate and size, and for
 * a video its kind and the original found for it (`video_originals`); with
 * [ids], only those Tracks (a Fix Songs run just wrote them).
 */
export const selectLibraryHealthSongs = (db: LibraryDatabase, ids?: readonly number[]) => {
  if (ids !== undefined)
    return chunks(ids).flatMap((some) => healthSongs(db, inArray(schema.tracks.id, some)));
  return healthSongs(db);
};

const healthSongs = (db: LibraryDatabase, only?: SQL) => {
  const { tracks, artists, albums, genres, artwork, videoOriginals, trackGenreDecisions } = schema;
  const { genreChanges } = schema;
  return db
    .select({
      id: tracks.id,
      path: filePath,
      videoId: tracks.videoId,
      title: tracks.title,
      artist: tracks.artistCredit,
      album: albums.title,
      albumId: tracks.albumId,
      durationMs: tracks.durationMs,
      genre: genres.name,
      // What the genre pass offers in the tag's place, while the song has that tag. Never again
      // once the listener undid a replacement (`genre_changes`).
      genreReplacement: sql<string | null>`CASE WHEN ${genreChanges.state} IN ('undoing', 'undone')
        THEN NULL ELSE ${trackGenreDecisions.offer} END`,
      // The one it has beside its own, confirmed or probable (#2813).
      besideGenre: trackGenreDecisions.genre,
      hasLyrics: tracks.hasLyrics,
      trackNumber: tracks.trackNumber,
      discNumber: tracks.discNumber,
      year: tracks.year,
      explicit: tracks.explicit,
      thumbPath: artwork.thumbPath,
      recordingKey: tracks.recordingKey,
      bitrateKbps: tracks.bitrateKbps,
      sizeBytes: tracks.sizeBytes,
      albumless: sql.raw(albumlessSql(`"albums"."title"`, `"tracks"`)) as SQL<
        "song" | "video" | null
      >,
      // Music Videos: the file's kind and the original the background search found for it.
      videoType: tracks.videoType,
      original: videoOriginals.original,
    })
    .from(tracks)
    .innerJoin(artists, eq(tracks.artistId, artists.id))
    .innerJoin(albums, eq(tracks.albumId, albums.id))
    .leftJoin(genres, eq(tracks.genreId, genres.id))
    .leftJoin(artwork, eq(tracks.artworkHash, artwork.hash))
    .leftJoin(videoOriginals, eq(tracks.videoId, videoOriginals.videoId))
    .leftJoin(
      trackGenreDecisions,
      and(
        eq(trackGenreDecisions.trackId, tracks.id),
        sql`${trackGenreDecisions.own} IS coalesce(${tracks.genres}, ${genres.name})`,
      ),
    )
    .leftJoin(genreChanges, eq(genreChanges.trackId, tracks.id))
    .where(only === undefined ? hasFile : and(hasFile, only))
    .orderBy(...BY_TITLE)
    .all();
};

/**
 * The plays, star and playlists (by id and name) of the Tracks [ids]: what a duplicate's copy
 * shows and what the copy that stays takes over (Core's `bestCopy`).
 */
export const selectDuplicateCopyDetails = (db: LibraryDatabase, ids: readonly number[]) => {
  const rows: {
    id: number;
    plays: number;
    favorite: number;
    playlists: string | null;
  }[] = [];
  for (const some of chunks(ids))
    rows.push(
      ...db
        .select({
          id: schema.tracks.id,
          plays: sql<number>`(SELECT count(*) FROM play_events WHERE play_events.track_id = tracks.id
            AND NOT play_events.removed)`,
          favorite: sql<number>`EXISTS (SELECT 1 FROM favorites
            WHERE favorites.track_id = tracks.id AND favorites.deleted = 0)`,
          playlists: sql<
            string | null
          >`(SELECT group_concat(playlists.id || char(30) || playlists.name, char(31))
            FROM playlists WHERE playlists.id IN (SELECT DISTINCT playlist_items.playlist_id
            FROM playlist_items WHERE playlist_items.track_id = tracks.id AND playlist_items.deleted = 0))`,
        })
        .from(schema.tracks)
        .where(inArray(schema.tracks.id, some))
        .all(),
    );
  return rows.map(({ id, plays, favorite, playlists }) => ({
    id,
    plays,
    favorite: Boolean(favorite),
    playlists: (playlists ?? "")
      .split("\u001f")
      .filter((entry) => entry !== "")
      .map((entry) => {
        const [playlistId = "0", name = ""] = entry.split("\u001e");
        return { id: Number(playlistId), name };
      }),
  }));
};

/**
 * The indexed files under [roots], for an incremental scan to skip the
 * unchanged ones, with the length and artist credit that tell a voice note
 * (Core's `isVoiceNoteOrRecording`).
 */
export const selectKnownFiles = (db: LibraryDatabase, roots: readonly string[]) => {
  if (roots.length === 0) return [];
  const { tracks } = schema;
  const under = roots.map(
    (root) => sql`substr(${tracks.path}, 1, length(${root}) + 1) = ${`${root}/`}`,
  );
  return db
    .select({
      path: filePath,
      sizeBytes: tracks.sizeBytes,
      modifiedAt: tracks.modifiedAt,
      durationMs: tracks.durationMs,
      artist: tracks.artistCredit,
    })
    .from(tracks)
    .where(and(hasFile, sql.join(under, sql` OR `)))
    .all();
};

/**
 * Deletes the tracks at `paths`; their stars go with them, and so do the
 * playlist entries still holding them (keep those first where they stay,
 * `keepPlaylistEntries`). Their play history stays with their songs, which keep each
 * track's album and every artist its credit names (`keepLeavingCredits`), so Stats still
 * credits them. Run it in the transaction that prunes what the tracks leave empty.
 */
export const deleteTracks = (db: LibraryDatabase, paths: readonly string[]): void => {
  for (const some of chunks(paths)) deleteTracksWhere(db, inArray(schema.tracks.path, some));
};

/** Deletes the Tracks with these ids, missing songs included, as `deleteTracks` deletes files'. */
export const deleteTracksById = (db: LibraryDatabase, ids: readonly number[]): void => {
  for (const some of chunks(ids)) deleteTracksWhere(db, inArray(schema.tracks.id, some));
};

/**
 * The entries of the Tracks [which] picks in collaborative playlists of other accounts stay: each
 * becomes the entry a song without a file is here (Core's `leavingSongEntry`), and keeps the
 * Library entry it came as, so nothing changes for the other members and no removal goes to
 * this device's account.
 */
const keepMemberEntries = (db: LibraryDatabase, which: SQL): void => {
  const { tracks, albums, playlistItems, playlists, collaborations } = schema;
  // Most devices are in no other account's playlist: nothing to keep, and no join to run.
  const member = db
    .select({ id: collaborations.playlistSyncId })
    .from(collaborations)
    .where(eq(collaborations.owned, false))
    .limit(1)
    .all();
  if (member.length === 0) return;
  const entries = db
    .select({ id: playlistItems.id, ...leavingSongColumns })
    .from(playlistItems)
    .innerJoin(tracks, eq(playlistItems.trackId, tracks.id))
    .innerJoin(albums, eq(tracks.albumId, albums.id))
    .innerJoin(playlists, eq(playlistItems.playlistId, playlists.id))
    .innerJoin(
      collaborations,
      and(eq(collaborations.playlistSyncId, playlists.syncId), eq(collaborations.owned, false)),
    )
    .where(which)
    .all();
  for (const entry of entries) {
    const ytSong = writePlaylistEntrySong(leavingSongEntry(leavingSong(entry)));
    db.update(playlistItems)
      .set({ trackId: null, ytSong, matchTitle: storedMatchTitle(ytSong) })
      .where(eq(playlistItems.id, entry.id))
      .run();
  }
};

/** Deletes the tracks [which] picks (a chunk's worth), keeping what their plays need. */
const deleteTracksWhere = (db: LibraryDatabase, which: SQL): void => {
  const { tracks } = schema;
  const leaving = db.select({ id: tracks.id }).from(tracks).where(which);
  // Their plays keep counting for the artists and album their songs keep.
  const ids = leaving.all().map((row) => row.id);
  linkFileSongs(db, unlinkedTracks(db, ids));
  keepLeavingCredits(db, ids);
  keepMemberEntries(db, which);
  // An entry no longer goes with its track by itself (migration 0056).
  db.delete(schema.playlistItems).where(inArray(schema.playlistItems.trackId, leaving)).run();
  db.delete(tracks).where(which).run();
  forgetTrackGenreCopies(db, ids);
};

/** Home's random grid needs every playable id but sleep noise's, without decoding song metadata or history. */
export const selectPlayableSongIds = (db: LibraryDatabase): number[] =>
  db
    .select({ id: schema.tracks.id })
    .from(schema.tracks)
    .where(
      and(
        hasFile,
        sql`(${schema.tracks.genreId} IS NOT (SELECT id FROM genres WHERE key = ${identityKey(NOISE_FAMILY.name)})
          OR ${schema.tracks.genreId} IS NULL)`,
      ),
    )
    .orderBy(schema.tracks.id)
    .all()
    .map((row) => row.id);
