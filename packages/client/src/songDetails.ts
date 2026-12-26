/**
 * What the Song Details card reads of a song (#2876): its genres, its plays and its file, and a
 * genre for a song that has none stored. Nothing here asks anything online or writes.
 */
import {
  filedAsFunk,
  genreProfile,
  identityKey,
  recordingKey,
  splitCredit,
  strongestFamily,
  type GenreProfileOf,
  type GenreRecording,
  type LastFmSong,
  type NamedGenre,
  type SongDetailGenre,
  type SongFile,
  type YtSong,
} from "@wave/core";
import { sql } from "drizzle-orm";

import type { LibraryDatabase } from "./db/database.ts";
import { genreTrack, knownSongsBy, trackListedGenres } from "./db/genreClassifications.ts";
import { selectMatchingSong } from "./db/matchingSong.ts";
import {
  songFileSql,
  songsMatching,
  songsOfRecording,
  songVideoSql,
  streamCandidate,
} from "./db/songs.ts";
import { songPlaysIn } from "./db/stats.ts";
import { streamGenres } from "./db/streamedGenres.ts";
import { selectSongFile } from "./db/tracks.ts";
import { genresWithoutLookup } from "./genreClassifier.ts";

/** A song as a list or a player has it without its file. */
export type ListedSong = Pick<
  YtSong,
  "title" | "artists" | "album" | "durationMs" | "artworkUrl"
> & {
  /** Absent for an unsearched song. */
  readonly videoId?: string;
};

/**
 * A song as its menu holds it: the Library's, one listed without a file, streamed or unsearched, or
 * a listed one with the Library song it is by now.
 */
export type DetailedSong =
  | { readonly trackId: number; readonly song?: ListedSong }
  | { readonly trackId?: undefined; readonly song: ListedSong };

export interface SongDetailsRead {
  readonly genres: readonly SongDetailGenre[];
  readonly plays: number;
  readonly lastPlayedAt: number | null;
  /** The Library song's file; null without one. */
  readonly file: SongFile | null;
  /** The song as a genre is decided for it, and its year; null when it's gone. */
  readonly copy: { readonly recording: GenreRecording; readonly year: number | null } | null;
}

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

/** Whether a Library song of one of [artists] is Brazilian funk by its own genres (#2855). */
const knownForBrazilianFunk = (db: LibraryDatabase, artists: readonly string[]): boolean =>
  db.get(sql`SELECT 1 FROM brazilian_funk_artists f JOIN artists a ON a.id = f.artist_id
    WHERE a.key IN (SELECT value FROM json_each(${JSON.stringify(artists.map(identityKey))}))`) !=
  null;

/**
 * The stored genres of a song streamed as [videoIds]: those of the first with its own, else the one
 * the first classification hints at.
 */
const streamListedGenres = (
  db: LibraryDatabase,
  videoIds: readonly string[],
): readonly NamedGenre[] => {
  const stored = streamGenres(db, videoIds);
  const known = videoIds.flatMap((videoId) => stored.get(videoId) ?? []);
  const own = known.find(({ genres }) => genres !== null)?.genres;
  if (own != null) return own.map((name) => ({ name, probable: false }));
  // As the Library keeps only the first beside a song without a genre.
  const hints = known.find(({ genreHints }) => genreHints?.length)?.genreHints ?? [];
  return hints.slice(0, 1).map((name) => ({ name, probable: true }));
};

/** [song] as a genre is decided for it. */
const listedRecording = (song: ListedSong): GenreRecording => ({
  title: song.title,
  credit: song.artists.join(", "),
  album: song.album,
  durationMs: song.durationMs ?? 0,
});

/** The songs plays point at that [song]'s stream or listing matches. */
const listedSongIds = (db: LibraryDatabase, song: ListedSong): readonly number[] => {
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

/** The Library file [song] is: the one its own songs show as, else the one a stream resolves to. */
const listedFile = (db: LibraryDatabase, song: ListedSong, own: readonly number[]): number | null =>
  (own.length === 0
    ? null
    : db.get<{ file: number | null }>(sql`SELECT ${songFileSql(sql`${own[0]}`)} AS file`)?.file) ??
  selectMatchingSong(db, { ...song, artists: [...song.artists] })?.id ??
  null;

/**
 * The songs plays point at that are [detailed], each once, its own first. A stream heard under
 * another album, or none, is a song apart from the file it plays as, so they are found by the file,
 * the same from whichever row (`songsOfRecording`); a song with no file is looked for as it's listed.
 */
export const songIdsOf = (
  db: LibraryDatabase,
  { trackId, song }: DetailedSong,
): readonly number[] => {
  const listed = song === undefined || trackId !== undefined ? [] : listedSongIds(db, song);
  const file = trackId ?? (song === undefined ? null : listedFile(db, song, listed));
  const own =
    file === null
      ? listed
      : db
          .all<{ id: number }>(sql`SELECT song_id AS id FROM song_files WHERE track_id = ${file}`)
          .map(({ id }) => id);
  const recording =
    (file === null ? undefined : genreTrack(db, file)?.recording) ??
    (song && listedRecording(song));
  return [...new Set([...own, ...(recording ? songsOfRecording(db, recording) : [])])];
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
  const matched = db.all<{ file: number | null; video: string | null }>(
    sql`SELECT ${songFileSql(sql`value`)} AS file, ${songVideoSql(sql`value`)} AS video
      FROM json_each(${JSON.stringify(songIds)}) ORDER BY key`,
  );
  const trackId = detailed.trackId ?? matched[0]?.file ?? null;
  const videoIds = [
    ...new Set(
      [detailed.song?.videoId, ...matched.map(({ video }) => video)].filter((id) => id != null),
    ),
  ];
  const copy =
    detailed.trackId !== undefined
      ? genreTrack(db, detailed.trackId)
      : { recording: listedRecording(detailed.song), year: null };

  let genres = trackId === null ? [] : trackListedGenres(db, trackId);
  if (genres.length === 0 && videoIds.length > 0)
    genres = filedAsFunk(streamListedGenres(db, videoIds), () =>
      knownForBrazilianFunk(db, splitCredit(copy?.recording.credit ?? "")),
    );
  return {
    genres: withPages(db, genres),
    plays,
    lastPlayedAt: latest,
    file: detailed.trackId !== undefined ? selectSongFile(db, detailed.trackId) : null,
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
  if (decided.length > 0)
    return withPages(
      db,
      filedAsFunk(decided, () => knownForBrazilianFunk(db, artists)),
    );
  for (const artist of artists) {
    const profile = genreProfile(
      knownSongsBy(db, [artist]).map(({ genres }) => ({ genre: null, genres })),
    );
    const family = strongestFamily(profile ?? profileOf(artist) ?? new Map());
    if (family !== null)
      return withPages(db, [{ name: family, probable: true }]).map((genre) => ({
        ...genre,
        standIn: true,
      }));
  }
  return [];
};
