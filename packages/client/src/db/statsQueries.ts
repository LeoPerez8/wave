import {
  countedGenreSongIds,
  ARTIST_MOST_PLAYED,
  artistStats,
  rankSongPlays,
  snapshotSongOf,
  snapshotSongVideoId,
  type ArtistStats as ArtistStatsLines,
  type Catalogue,
  genrePlayShares,
  statsWindow,
  type MixedSong,
  type RecapSongGenre,
  type SongPlayTotals,
  type StatsPeriod,
  type StatsWindow,
  type YtAlbumSong,
} from "@wave/core";
import * as Effect from "effect/Effect";
import type { SongRow } from "../types.ts";
import type { LibraryDatabase } from "./database.ts";
import {
  playedArtistSongs,
  playedEntityTotals,
  type PlayedAlbum,
  type PlayedArtist,
  type PlayedEntityLimits,
  type PlayedEntityTotals,
  type PlayedArtistSongs,
} from "./playedEntities.ts";
import {
  genreSongCounts,
  genreCountsOf,
  type GenreSongCount,
  songGenres,
  songPlayTotals,
} from "./stats.ts";
import { streamedSongsOf } from "./streamedSongs.ts";
import { selectLibrarySongs } from "./tracks.ts";

export interface Ranked<A> {
  readonly item: A;
  readonly countedPlays: number;
}

export type StatsSong = MixedSong<YtAlbumSong, SongRow>;

export interface TopAlbumsAndArtists {
  readonly albums: readonly Ranked<PlayedAlbum>[];
  readonly artists: readonly Ranked<PlayedArtist>[];
}

/** The phone supplies its scheduled reads. Desktop reads the same queries in main. */
export interface StatsReads<E> {
  readonly genreSongCounts?: (window: StatsWindow) => Effect.Effect<readonly GenreSongCount[], E>;
  readonly songPlayTotals: (
    window: StatsWindow,
    limit?: number,
  ) => Effect.Effect<readonly SongPlayTotals[], E>;
  /** The Library's songs, one without a file on this phone included: its plays count too. */
  readonly librarySongs: (ids: readonly number[]) => Effect.Effect<readonly SongRow[], E>;
  readonly streamedSongsByIds: (
    ids: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, YtAlbumSong>, E>;
  readonly playedEntityTotals: (
    window: StatsWindow,
    limits?: PlayedEntityLimits,
  ) => Effect.Effect<PlayedEntityTotals, E>;
  readonly songGenres: (
    ids: readonly (number | string)[],
    includeStreamed: boolean,
  ) => Effect.Effect<readonly RecapSongGenre[], E>;
}

type ArtistStatsReads<E> = Pick<StatsReads<E>, "librarySongs" | "streamedSongsByIds"> & {
  readonly playedArtistSongs: (
    artistId: number,
    now: number,
  ) => Effect.Effect<PlayedArtistSongs, E>;
};

export const statsDatabaseReads = (
  db: LibraryDatabase,
): StatsReads<never> & ArtistStatsReads<never> => ({
  playedArtistSongs: (artistId, now) => Effect.sync(() => playedArtistSongs(db, artistId, now)),
  songPlayTotals: (window, limit) => Effect.sync(() => songPlayTotals(db, window, limit)),
  genreSongCounts: (window) => Effect.sync(() => genreSongCounts(db, window)),
  librarySongs: (ids) => Effect.sync(() => selectLibrarySongs(db, ids)),
  streamedSongsByIds: (ids) => Effect.sync(() => streamedSongsOf(db, ids)),
  playedEntityTotals: (window, limits) => Effect.sync(() => playedEntityTotals(db, window, limits)),
  songGenres: (ids, includeStreamed) => Effect.sync(() => songGenres(db, ids, includeStreamed)),
});

/** An artist's all-time listening totals with the same loaded song rows on both apps. */
export type ArtistListeningStats =
  | Extract<ArtistStatsLines, { readonly played: false }>
  | (Omit<Extract<ArtistStatsLines, { readonly played: true }>, "mostPlayed"> & {
      readonly mostPlayed: readonly Ranked<StatsSong>[];
    });

/** The artist page's stats block, assembled from the shared reads and ranking rules. */
export const artistListeningStats = <E>(
  store: ArtistStatsReads<E>,
  artistId: number,
  strings: Catalogue,
  now = Date.now,
): Effect.Effect<ArtistListeningStats, E> =>
  Effect.gen(function* () {
    const at = now();
    const plays = yield* store.playedArtistSongs(artistId, at);
    const stats = artistStats({ artistId, now: at, ...plays }, strings);
    if (!stats.played) return stats;
    const ranking = rankSongPlays(
      [
        ...stats.mostPlayed.map(({ id, ...totals }): SongPlayTotals => ({
          ...totals,
          song: { kind: "library", id },
        })),
        ...plays.streamedSongPlays,
      ],
      ARTIST_MOST_PLAYED,
    );
    const mostPlayed = yield* rankSongs(store, ranking);
    return { ...stats, mostPlayed };
  });

/**
 * The video id a ranked [song] is read by among the streamed songs: a streamed song's, or a
 * snapshot song's (Core's `snapshotSongVideoId`); null for a Library song.
 */
const streamedIdOf = (song: SongPlayTotals["song"]): string | null => {
  if (song.kind === "yt") return song.videoId;
  const snapshot = snapshotSongOf(song);
  return snapshot === null ? null : snapshotSongVideoId(snapshot);
};

/**
 * Loads the rows of a song ranking, in order, skipping songs that have left the Library. A
 * song with no file and no known video (Core's `snapshotSongRef`) shows as a YT Music song
 * with the credit and cover it keeps, which a tap searches for (#2472).
 */
export const rankSongs = <E>(
  store: Pick<StatsReads<E>, "librarySongs" | "streamedSongsByIds">,
  ranking: readonly SongPlayTotals[],
): Effect.Effect<readonly Ranked<StatsSong>[], E> =>
  Effect.map(
    songRows(
      store,
      ranking.map(({ song }) => song),
    ),
    (rowOf) =>
      ranking.flatMap(({ song, countedPlays }): Ranked<StatsSong>[] => {
        const item = rowOf(song);
        return item === undefined ? [] : [{ item, countedPlays }];
      }),
  );

/** The rows of [songs] as `rankSongs` loads them, by song; undefined for one that left the Library. */
export const songRows = <E>(
  store: Pick<StatsReads<E>, "librarySongs" | "streamedSongsByIds">,
  songs: readonly SongPlayTotals["song"][],
): Effect.Effect<(song: SongPlayTotals["song"]) => StatsSong | undefined, E> => {
  const ids = songs.flatMap((song) =>
    song.kind === "library" && snapshotSongOf(song) === null ? [song.id] : [],
  );
  const videoIds = songs.flatMap((song) => {
    const id = streamedIdOf(song);
    return id === null ? [] : [id];
  });
  return Effect.map(
    Effect.all([
      ids.length === 0 ? Effect.succeed([]) : store.librarySongs(ids),
      videoIds.length === 0
        ? Effect.succeed(new Map<string, YtAlbumSong>())
        : store.streamedSongsByIds(videoIds),
    ]),
    ([rows, streamed]) => {
      const byId = new Map(rows.map((row) => [row.id, row]));
      return (song): StatsSong | undefined => {
        const streamedId = streamedIdOf(song);
        if (streamedId === null) {
          const track = song.kind === "library" ? byId.get(song.id) : undefined;
          return track === undefined ? undefined : { source: "library", track };
        }
        const streamedSong = streamed.get(streamedId);
        return streamedSong === undefined ? undefined : { source: "stream", song: streamedSong };
      };
    },
  );
};

/** The two Home rankings share the same entity read as Stats. */
export const topAlbumsAndArtists = <E>(
  store: Pick<StatsReads<E>, "playedEntityTotals">,
  period: StatsPeriod,
  albumLimit: number,
  artistLimit: number,
  now = Date.now,
): Effect.Effect<TopAlbumsAndArtists, E> =>
  Effect.map(
    Effect.suspend(() =>
      store.playedEntityTotals(statsWindow(period, now()), {
        albums: albumLimit,
        artists: artistLimit,
      }),
    ),
    (totals) => ({
      albums: totals.albums.slice(0, albumLimit),
      artists: totals.artists.slice(0, artistLimit),
    }),
  );

/** Ranked songs, albums, artists and genre families, for either app's reading schedule. */
export const statsQueries = <E>(
  store: StatsReads<E>,
  includeStreamedGenres: Effect.Effect<boolean>,
  now = Date.now,
) => {
  const genresFor = (songs: readonly GenreSongCount[], limit?: number) =>
    Effect.gen(function* () {
      const includeStreamed = yield* includeStreamedGenres;
      const genres = yield* store.songGenres(countedGenreSongIds(songs), includeStreamed);
      return genrePlayShares(songs, genres, limit);
    });
  return {
    topSongs: (period: StatsPeriod, limit: number) =>
      Effect.flatMap(
        Effect.suspend(() => store.songPlayTotals(statsWindow(period, now()), limit)),
        (totals) => rankSongs(store, rankSongPlays(totals, limit)),
      ),
    topAlbums: (period: StatsPeriod, limit: number) =>
      Effect.map(topAlbumsAndArtists(store, period, limit, limit, now), (totals) => totals.albums),
    topArtists: (period: StatsPeriod, limit: number) =>
      Effect.map(topAlbumsAndArtists(store, period, limit, limit, now), (totals) => totals.artists),
    /** Every family played, the largest first. */
    genres: (period: StatsPeriod) =>
      Effect.gen(function* () {
        const window = statsWindow(period, now());
        const counts = yield* store.genreSongCounts?.(window) ??
          Effect.map(store.songPlayTotals(window), genreCountsOf);
        return yield* genresFor(counts, Infinity);
      }),
    overview: (period: StatsPeriod, limit: number) =>
      Effect.gen(function* () {
        const at = now();
        const totals = yield* store.songPlayTotals(statsWindow(period, at));
        const songs = yield* rankSongs(store, rankSongPlays(totals, limit));
        const entities = yield* topAlbumsAndArtists(store, period, limit, limit, () => at);
        const genres = yield* genresFor(genreCountsOf(totals));
        return {
          ...entities,
          songs,
          genres,
          hasPlays: totals.length > 0 || entities.albums.length > 0 || entities.artists.length > 0,
        };
      }),
  };
};
