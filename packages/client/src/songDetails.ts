/**
 * What the Song Details card reads of a song (#2876): its genres, its plays and its file, and a
 * genre for a song that has none stored. Nothing here asks anything online or writes.
 */
import {
  funkGenre,
  genreProfile,
  identityKey,
  recordingKey,
  splitCredit,
  strongestFamily,
  type GenreProfileOf,
  type GenreRecording,
  type LastFmSong,
  type SongDetailGenre,
  type SongFile,
  type YtSong,
} from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./db/database.ts";
import { genreTrack, knownSongsBy, trackListedGenres } from "./db/genreClassifications.ts";
import { songFileSql, songsMatching, songVideoSql, streamCandidate } from "./db/songs.ts";
import { songPlaysIn } from "./db/stats.ts";
import { streamGenres } from "./db/streamedGenres.ts";
import { selectSongFile } from "./db/tracks.ts";
import { genresWithoutLookup, lastFmOf } from "./genreClassifier.ts";

/** A song as its menu holds it: the Library's, or one listed without a file, streamed or unsearched. */
export type DetailedSong =
  | { readonly trackId: number }
  | {
      readonly song: Pick<YtSong, "title" | "artists" | "album" | "durationMs" | "artworkUrl"> & {
        /** Absent for an unsearched song. */
        readonly videoId?: string;
      };
    };

export interface SongDetailsRead {
  readonly genres: readonly SongDetailGenre[];
  readonly plays: number;
  readonly lastPlayedAt: number | null;
  /** The Library song's file; null without one. */
  readonly file: SongFile | null;
  /** The song as a genre is decided for it, and its year; null when it's gone. */
  readonly copy: { readonly recording: GenreRecording; readonly year: number | null } | null;
}

/** A genre's name, before the Library is asked for its page. */
type NamedGenre = Omit<SongDetailGenre, "genreId">;

/** [genres] with the page the Library has of each. */
const withPages = (
  db: LibraryDatabase,
  genres: readonly NamedGenre[],
): readonly SongDetailGenre[] => {
  if (genres.length === 0) return [];
  const pages = new Map(
    db
      .all<{ key: string; id: number }>(
        sql`SELECT g.key, g.id FROM genres g
          WHERE g.key IN (SELECT value FROM json_each(${JSON.stringify(
            genres.map(({ name }) => identityKey(name)),
          )})) AND EXISTS (SELECT 1 FROM genre_order o WHERE o.genre_id = g.id)`,
      )
      .map(({ key, id }) => [key, id]),
  );
  return genres.map((genre) => ({ ...genre, genreId: pages.get(identityKey(genre.name)) ?? null }));
};

/**
 * [genres] of a song with no file here, by [artists], as Library › Genres would file them (#2855): a
 * store's name for either funk gives way to Brazilian funk when another of them, or a Library song
 * of one of its artists, says so.
 */
const filedAsFunk = (
  db: LibraryDatabase,
  genres: readonly NamedGenre[],
  artists: readonly string[],
): readonly NamedGenre[] => {
  const others = genres.filter(({ name }) => funkGenre(name)?.ambiguous !== true);
  if (others.length === genres.length) return genres;
  if (others.some(({ name }) => funkGenre(name)?.brazilian === true)) return others;
  const known = db.get(sql`SELECT 1 FROM brazilian_funk_artists f
    JOIN artists a ON a.id = f.artist_id
    WHERE a.key IN (SELECT value FROM json_each(${JSON.stringify(artists.map(identityKey))}))`);
  return known == null ? genres : [{ name: "Brazilian Funk", probable: true }, ...others];
};

/** The stored genres of the stream [videoId]: its own, else the one its classification hints at. */
const streamListedGenres = (db: LibraryDatabase, videoId: string): readonly NamedGenre[] => {
  const known = streamGenres(db, [videoId]).get(videoId);
  if (known?.genres != null) return known.genres.map((name) => ({ name, probable: false }));
  // As the Library keeps only the first beside a song without a genre.
  return (known?.genreHints ?? []).slice(0, 1).map((name) => ({ name, probable: true }));
};

/** The songs plays point at that are [detailed]: its file's, or those its stream or listing matches. */
const songIdsOf = (db: LibraryDatabase, detailed: DetailedSong): readonly number[] => {
  if ("trackId" in detailed)
    return db
      .all<{ id: number }>(
        sql`SELECT song_id AS id FROM song_files WHERE track_id = ${detailed.trackId}`,
      )
      .map(({ id }) => id);
  const { song } = detailed;
  const { candidate } = streamCandidate(
    { ...song, videoId: song.videoId ?? "", explicit: false, albumId: null },
    recordingKey({
      title: song.title,
      album: song.album,
      albumArtist: song.artists[0] ?? "",
      discNumber: null,
      trackNumber: null,
    }),
  );
  return songsMatching(db, candidate);
};

/** What the card reads of [detailed] as it opens, its plays as Stats counts all time at [now]. */
export const selectSongDetails = (
  db: LibraryDatabase,
  detailed: DetailedSong,
  now: number,
): SongDetailsRead => {
  const songIds = songIdsOf(db, detailed);
  const ids = sql`SELECT value FROM json_each(${JSON.stringify(songIds)})`;
  const { plays, latest } = db.get<{ plays: number; latest: number | null }>(
    sql`SELECT coalesce(sum(plays), 0) AS plays, max(latest) AS latest
      FROM (${songPlaysIn({ from: null, to: now }, ids)})`,
  )!;

  // What the song shows as, here or streamed: a genre either has is the song's.
  const matched =
    songIds.length === 0
      ? undefined
      : db.get<{ file: number | null; video: string | null }>(
          sql`SELECT ${songFileSql(sql`${songIds[0]}`)} AS file, ${songVideoSql(sql`${songIds[0]}`)} AS video`,
        );
  const trackId = "trackId" in detailed ? detailed.trackId : (matched?.file ?? null);
  const videoId = ("song" in detailed ? detailed.song.videoId : null) ?? matched?.video ?? null;
  const copy =
    "trackId" in detailed
      ? genreTrack(db, detailed.trackId)
      : {
          recording: {
            title: detailed.song.title,
            credit: detailed.song.artists.join(", "),
            album: detailed.song.album,
            durationMs: detailed.song.durationMs ?? 0,
          },
          year: null,
        };

  let genres = trackId === null ? [] : trackListedGenres(db, trackId);
  if (genres.length === 0 && videoId !== null)
    genres = filedAsFunk(
      db,
      streamListedGenres(db, videoId),
      splitCredit(copy?.recording.credit ?? ""),
    );
  return {
    genres: withPages(db, genres),
    plays,
    lastPlayedAt: latest,
    file: "trackId" in detailed ? selectSongFile(db, detailed.trackId) : null,
    copy,
  };
};

/**
 * A genre for a song with none stored, from what ships with Wave ([lastFm], `lastFmOf`) and what
 * this device has: the genre decision's, else its artist's strongest family, always probable. The
 * artist's profile is their Library songs', or the one [profileOf] keeps.
 */
export const selectLikelyGenres = (
  db: LibraryDatabase,
  recording: GenreRecording,
  lastFm: LastFmSong | null,
  profileOf: GenreProfileOf,
): readonly SongDetailGenre[] => {
  const artists = splitCredit(recording.credit);
  const decided = genresWithoutLookup(db, recording, lastFm);
  if (decided.length > 0) return withPages(db, filedAsFunk(db, decided, artists));
  for (const artist of artists) {
    const profile = genreProfile(
      knownSongsBy(db, [artist]).map(({ genres }) => ({ genre: null, genres })),
    );
    const family = strongestFamily(profile ?? profileOf(artist) ?? new Map());
    if (family !== null) return withPages(db, [{ name: family, probable: true }]);
  }
  return [];
};

export { lastFmOf };
