/**
 * Starred songs without a file (docs/spec.md, Favorites): a favorite stars a song
 * (`stars.ts`), and a starred song with no Library file is listed, played and synced as the
 * song it streams (Core's `FavoriteWithoutFile`), built from its song (`songs`, its first
 * video). Starring a YT Music song links it to its song first (`addFavoritesWithoutFile`), so
 * a download of it, or a file the Library has of it, is the same starred song. Kept free of
 * Expo for the store tests.
 */
import {
  joinArtists,
  parseTrackId,
  starWireId,
  UNKNOWN_ALBUM,
  type FavoriteWithoutFile,
  type NewFavoriteWithoutFile,
  type StoredPlaylistSong,
} from "@wave/core";
import { sql, type SQL } from "drizzle-orm";

import type { LibraryDatabase } from "./database.ts";
import { linkToSong, snapshotCandidate, streamCandidate } from "./songs.ts";
import { songFavoriteId, songOfFavoriteId, starSongs, type UnstarredSong } from "./stars.ts";

/** The song [favorite] stars, linked (Core's `linkSong`) and made when no song is it yet. */
export const linkFavoriteSong = (db: LibraryDatabase, favorite: NewFavoriteWithoutFile): number => {
  const ref = parseTrackId(favorite.id);
  const recordingKey = ref === null ? favorite.id : null;
  const { song } = favorite;
  const link =
    song.source === "stream"
      ? streamCandidate({ ...song.song, albumId: song.song.albumId ?? null }, recordingKey)
      : snapshotCandidate({
          recordingKey,
          title: song.song.title,
          artist: joinArtists(song.song.artists),
          album: song.song.album,
          durationMs: song.song.durationMs,
          artworkUrl: song.song.artworkUrl,
        });
  const candidate =
    ref?.kind === "yt" && song.source !== "stream"
      ? { ...link.candidate, videoIds: [ref.videoId] }
      : link.candidate;
  return linkToSong(db, candidate, link.credit).songId;
};

/**
 * Stars the songs [favorites] are (YT Music songs, or songs without a file), each linked to
 * its song first: a song starred already keeps its star date, and one unstarred before is
 * starred again at [now]. A song the Library has a file of is that song, starred. Each change
 * waits to go up to the Wave account.
 */
export const addFavoritesWithoutFile = (
  db: LibraryDatabase,
  favorites: readonly NewFavoriteWithoutFile[],
  now: number,
): void => {
  if (favorites.length === 0) return;
  db.transaction((tx) => {
    starSongs(
      tx,
      favorites.map((favorite) => linkFavoriteSong(tx, favorite)),
      true,
      now,
    );
  });
};

/**
 * Unstars the songs the favorite ids [ids] name (`songOfFavoriteId`): each star stays as a
 * tombstone that goes up to the Wave account. Ids no starred song has are left alone. Returns
 * the stars it took off, for Undo (`restoreStars`).
 */
export const removeFavoritesWithoutFile = (
  db: LibraryDatabase,
  ids: readonly string[],
  now: number,
): UnstarredSong[] => {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return [];
  return db.transaction((tx) =>
    starSongs(
      tx,
      unique.flatMap((id) => songOfFavoriteId(tx, id) ?? []),
      false,
      now,
    ),
  );
};

/** A starred song without a file, as read. */
interface StarredRow {
  readonly songId: number;
  readonly syncId: string | null;
  readonly addedAt: number;
  readonly changedAt: number;
  readonly title: string;
  readonly artist: string;
  readonly album: string | null;
  readonly durationMs: number | null;
  readonly artworkUrl: string | null;
  readonly videoId: string | null;
  readonly recordingKey: string | null;
  /** Its artists' names as a JSON array. */
  readonly artists: string;
}

/** Whether the song [songId] (an SQL expression) has a Library file now. */
export const songHasFile = (songId: SQL): SQL =>
  sql`EXISTS (SELECT 1 FROM song_files AS sf JOIN tracks AS st ON st.id = sf.track_id
    WHERE sf.song_id = ${songId})`;

/** An alias of the song [songId] with [prefix] (`v:`, `k:`), without it: the first, by alias. */
const aliasOf = (songId: SQL, prefix: string): SQL =>
  sql`(SELECT substr(alias, 3) FROM song_aliases WHERE song_id = ${songId}
    AND substr(alias, 1, 2) = ${prefix} ORDER BY alias LIMIT 1)`;

/** The starred songs [where] picks, newest star first, up to [limit]. */
const starredSongs = (db: LibraryDatabase, where: SQL, limit?: number): StarredRow[] =>
  db.all<StarredRow>(
    sql`SELECT * FROM (SELECT s.song_id AS "songId", s.sync_id AS "syncId",
        s.added_at AS "addedAt", s.changed_at AS "changedAt", so.title AS "title", so.artist AS "artist", so.album AS "album",
        so.duration_ms AS "durationMs", so.artwork_url AS "artworkUrl",
        ${aliasOf(sql`s.song_id`, "v:")} AS "videoId",
        ${aliasOf(sql`s.song_id`, "k:")} AS "recordingKey",
        (SELECT json_group_array(name) FROM (SELECT name FROM song_artists
          WHERE song_id = s.song_id ORDER BY position)) AS "artists"
      FROM song_stars AS s JOIN songs AS so ON so.id = s.song_id
      WHERE NOT s.deleted AND ${where}
      ORDER BY s.added_at DESC, s.song_id DESC
      ${limit === undefined ? sql`` : sql`LIMIT ${limit}`})`,
  );

/** The starred songs without a file [where] picks, newest star first, up to [limit]. */
const starredWithoutFile = (db: LibraryDatabase, where: SQL, limit?: number): StarredRow[] =>
  starredSongs(db, sql`NOT ${songHasFile(sql`s.song_id`)} AND ${where}`, limit);

/** The song [row] streams (its video), or the unsearched song it is. */
const storedSong = (row: StarredRow): StoredPlaylistSong => {
  const named = JSON.parse(row.artists) as string[];
  const artists = named.length > 0 ? named : row.artist === "" ? [] : [row.artist];
  const listed = {
    title: row.title,
    artists,
    album: row.album === null || row.album === "" || row.album === UNKNOWN_ALBUM ? null : row.album,
    durationMs: row.durationMs,
    artworkUrl: row.artworkUrl,
  };
  return row.videoId === null
    ? { source: "unsearched", song: listed }
    : {
        source: "stream",
        song: { videoId: row.videoId, ...listed, explicit: false, albumId: null },
      };
};

/** The id a starred song without a file is listed under: its id on the Wave account. */
const favoriteId = (row: StarredRow): string =>
  starWireId({
    fileKey: null,
    syncId: row.syncId,
    videoId: row.videoId,
    recordingKey: row.recordingKey,
  }) ?? songFavoriteId(row.songId);

const favoriteOf = (row: StarredRow): FavoriteWithoutFile => ({
  id: favoriteId(row),
  song: storedSong(row),
  addedAt: row.addedAt,
});

/** Every starred song without a file (not the unstarred), newest star first. */
export const selectFavoritesWithoutFile = (db: LibraryDatabase): FavoriteWithoutFile[] =>
  starredWithoutFile(db, sql`1`).map(favoriteOf);

/** Every starred song without a file, with when its star last changed, newest star first. */
export const selectFavoritesWithoutFileChanged = (
  db: LibraryDatabase,
): { readonly favorite: FavoriteWithoutFile; readonly changedAt: number }[] =>
  starredWithoutFile(db, sql`1`).map((row) => ({
    favorite: favoriteOf(row),
    changedAt: row.changedAt,
  }));

/** The newest [limit] starred songs without a file that stream (they have a video). */
export const selectStreamedFavorites = (
  db: LibraryDatabase,
  limit: number,
): FavoriteWithoutFile[] =>
  starredWithoutFile(db, sql`${aliasOf(sql`s.song_id`, "v:")} IS NOT NULL`, limit).map(favoriteOf);

/** The starred song without a file the favorite id [id] names, or null when there's none. */
export const selectFavoriteWithoutFile = (
  db: LibraryDatabase,
  id: string,
): FavoriteWithoutFile | null => {
  const songId = songOfFavoriteId(db, id);
  if (songId === null) return null;
  const row = starredWithoutFile(db, sql`s.song_id = ${songId}`)[0];
  return row === undefined ? null : favoriteOf(row);
};

/**
 * The song the starred song [songId] streams (its video), or the unsearched song it is, with a
 * Library file or without: what its star carries up when it leaves a `yt:` id for a file's key,
 * so a phone without the file finds the song. Null when it isn't starred.
 */
export const selectStarredSong = (
  db: LibraryDatabase,
  songId: number,
): StoredPlaylistSong | null => {
  const row = starredSongs(db, sql`s.song_id = ${songId}`)[0];
  return row === undefined ? null : storedSong(row);
};
