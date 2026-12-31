import {
  countedGenreSongIds,
  statsGenre,
  statsWindow,
  type StatsGenre,
  type StatsPeriod,
  type StatsWindow,
  type TrackRef,
} from "@wave/core";
import * as Effect from "effect/Effect";

import type { PlayedArtist, PlayedEntityTotal } from "./playedEntities.ts";
import { rankSongs, type Ranked, type StatsReads, type StatsSong } from "./statsQueries.ts";

/** A genre's page in Stats: the family's share, songs and artists over a period. */
export interface StatsGenrePage extends Omit<StatsGenre, "songs"> {
  readonly songs: readonly Ranked<StatsSong>[];
  readonly artists: readonly Ranked<PlayedArtist>[];
}

type GenreReads<E> = Pick<
  StatsReads<E>,
  "songPlayTotals" | "songGenres" | "librarySongs" | "streamedSongsByIds"
> & {
  readonly rankedSongArtists: (
    window: StatsWindow,
    songs: readonly TrackRef[],
  ) => Effect.Effect<readonly PlayedEntityTotal<PlayedArtist>[], E>;
};

/**
 * The page of the genre family [key] over [period], from the plays and genres its bar on the
 * podium is drawn from; null when none of its songs was played.
 */
export const statsGenrePage = <E>(
  store: GenreReads<E>,
  includeStreamedGenres: Effect.Effect<boolean>,
  key: string,
  period: StatsPeriod,
  now = Date.now,
): Effect.Effect<StatsGenrePage | null, E> =>
  Effect.gen(function* () {
    const window = statsWindow(period, now());
    const totals = yield* store.songPlayTotals(window);
    const ids = countedGenreSongIds(
      totals.map(({ song, countedPlays }) => ({
        id: song.kind === "library" ? song.id : song.videoId,
        countedPlays,
      })),
    );
    const genres = yield* store.songGenres(ids, yield* includeStreamedGenres);
    const genre = statsGenre(totals, genres, key);
    if (genre === null) return null;
    const songs = yield* rankSongs(store, genre.songs);
    const artists = yield* store.rankedSongArtists(
      window,
      genre.songs.map(({ song }) => song),
    );
    return { family: genre.family, share: genre.share, songs, artists };
  });
