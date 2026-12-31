import {
  type KeptSongs,
  type ArtistFirstPlay,
  type CountedListening,
  type DiscoveryPlays,
  type RecapSongGenre,
  type CreditedPlayTotals,
  type PlayTotals,
  type SongPlayTotals,
  type ListeningSums,
  EVERY_PLAY,
  STATS_SEE_ALL,
  type HabitPlay,
  type HabitsInput,
  type PlayedRelease,
  type StatsSongPlays,
  type StatsListeningInput,
  type StatsPeriod,
  type StatsWindow,
  type TrackRef,
} from "@wave/core";
import { discoveryPlays, type DiscoveredArtist } from "@wave/client/db/discovery";
import {
  playedTotalsRead,
  playedTotalsSteps,
  playedArtistSongsRead,
  playedArtistSongsSteps,
  keptArtistSongs,
  recapPlays,
  type PlayedArtist,
  type PlayedEntityLimits,
  type PlayedEntityTotals,
  type PlayedArtistSongs,
  type RecapPlays,
} from "@wave/client/db/playedEntities";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { listeningSums, selectCountedPlays, songCountedPlays } from "@wave/client/db/playTotals";
import { keptTotalsSteps } from "@wave/client/db/keptPlayTotals";
import {
  artistFirstPlays,
  artistPlays,
  countedListening,
  countedListeningPage,
  type CountedListeningPage,
  creditedPlayTotals,
  genreSongCounts,
  type GenreSongCount,
  songGenres,
  songPlayTotals,
  trackPlayTotals,
  type ArtistPlays,
} from "@wave/client/db/stats";
import { shownSongs } from "@wave/client/db/songs";
import { statsSongPlays } from "@wave/client/db/statsSongs";
import {
  neverPlayedSongs,
  playedReleases,
  genreMonthsHistory,
  statsTasteHistory,
  type GenreMonthsHistory,
  type StatsTasteHistory,
} from "@wave/client/db/statsTaste";
import { habitHourPlays, statsHabitsInput } from "@wave/client/db/statsHabits";
import { firstListedPlay, statsListeningInput } from "@wave/client/db/statsListening";
import { rankedSongArtistsRead } from "@wave/client/db/statsGenreArtists";
import {
  LIBRARY_READ_REPLAY,
  PLAY_TOTALS_FALLBACK,
  type LibraryStoreAccess,
  type LibraryStoreError,
} from "./libraryStoreAccess.ts";

/**
 * A settle step's size: summing or crediting 2 songs, seeding 250 of an
 * upgrade's plays, or counting again 24 days a write to the history marked
 * owed, one transaction each. At 12,000 songs on the desktop each
 * takes under 8 ms (`bench/keptPlayTotals.ts`).
 */
const KEPT_TOTALS_STEP = { songs: 2, plays: 250, days: 24 };

/** The Library store's listening totals: Stats, Recaps, artists' pages and the kept play totals. */
export interface StatsStore {
  /** Each of the songs [ids]' counted plays, by song id (those with any). */
  readonly countedPlays: (
    ids: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, number>, LibraryStoreError>;
  /**
   * Each of the queue's songs [trackIds]' counted plays over all time, by
   * track id (those with any), streamed songs included and merged into the
   * Library song they are: what Smart Shuffle and a Magic Queue's seeds
   * weigh songs by.
   */
  readonly songCountedPlays: (
    trackIds: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, number>, LibraryStoreError>;
  /**
   * Each track's counted plays within [window] (tracks still in the library),
   * in no order; with [trackIds], only those tracks'.
   */
  readonly trackPlayTotals: (
    window: StatsWindow,
    trackIds?: readonly number[],
  ) => Effect.Effect<readonly PlayTotals[], LibraryStoreError>;
  /**
   * Each song's counted plays within [window], streamed songs included, in
   * no order: a streamed song the Library has (by video id or recording
   * key) is that Library song's entry.
   */
  readonly songPlayTotals: (
    window: StatsWindow,
    limit?: number,
  ) => Effect.Effect<readonly SongPlayTotals[], LibraryStoreError>;
  readonly genreSongCounts: (
    window: StatsWindow,
  ) => Effect.Effect<readonly GenreSongCount[], LibraryStoreError>;
  /** Each song's own plays within [window], for Stats' Songs page (Core's `statsSongLists`). */
  readonly statsSongPlays: (
    window: StatsWindow,
  ) => Effect.Effect<readonly StatsSongPlays[], LibraryStoreError>;
  /** This calendar year's and the last 12 months' own plays up to [now], for Stats' Habits page (Core's `statsHabits`). */
  readonly statsHabitsInput: (now: number) => Effect.Effect<HabitsInput, LibraryStoreError>;
  /** The plays of one square of Habits' map of hours, up to [now] (Core's `habitHourSongs`). */
  readonly habitHourPlays: (
    cell: number,
    now: number,
  ) => Effect.Effect<readonly HabitPlay[], LibraryStoreError>;
  /** What each of the songs [ids] shows as in a ranking, by song id. */
  readonly shownSongs: (
    ids: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, SongPlayTotals["song"]>, LibraryStoreError>;
  /** What Stats' total and chart of time listened show for [period] (Core's `statsListening`). */
  readonly statsListening: (
    period: StatsPeriod,
    now: number,
  ) => Effect.Effect<StatsListeningInput, LibraryStoreError>;
  /** When Wave's first own play ever began, for the Time listened page's average; null without one. */
  readonly firstListedPlay: Effect.Effect<number | null, LibraryStoreError>;
  /**
   * Counted plays within [window] per album and credited artist (deleted
   * songs included; a collaboration in a row for each artist it credits), in
   * no order; Core's `albumPlayTotals` / `artistPlayTotals` group them.
   */
  readonly playedEntityTotals: (
    window: StatsWindow,
    limits?: PlayedEntityLimits,
  ) => Effect.Effect<PlayedEntityTotals, LibraryStoreError>;
  /** `playedEntityTotals`' artists, sharing Stats' replay when the windows match. */
  readonly playedArtistTotals: (
    window: StatsWindow,
    limit?: number,
  ) => Effect.Effect<PlayedEntityTotals["artists"], LibraryStoreError>;
  /** The artists of the ranked songs [songs] alone, by their counted plays within [window]. */
  readonly rankedSongArtists: (
    window: StatsWindow,
    songs: readonly TrackRef[],
  ) => Effect.Effect<PlayedEntityTotals["artists"], LibraryStoreError>;
  /** What the owner keeps (Library songs and playlists), for a light listener's follow suggestions. */
  readonly keptArtistSongs: Effect.Effect<KeptSongs<PlayedArtist>, LibraryStoreError>;
  readonly playedArtistSongs: (
    artistId: number,
    now: number,
  ) => Effect.Effect<PlayedArtistSongs, LibraryStoreError>;
  /**
   * What a Recap of [window] is computed from (Core's `recap`): its songs',
   * albums' and artists' counted plays, streamed plays included and credited
   * as Stats credits them, the songs' genres and the artists' first plays.
   */
  readonly recapPlays: (
    window: StatsWindow,
    includeStreamedGenres?: boolean,
  ) => Effect.Effect<RecapPlays, LibraryStoreError>;
  /** What Stats' Discovery page of [window] is worked out from (Core's `discovery`). */
  readonly discoveryPlays: (
    window: StatsWindow,
  ) => Effect.Effect<DiscoveryPlays<DiscoveredArtist>, LibraryStoreError>;
  /** Each song's counted plays within [window], with what says when it came out. */
  readonly playedReleases: (
    window: StatsWindow,
  ) => Effect.Effect<readonly PlayedRelease[], LibraryStoreError>;
  /** What Taste and Library shows besides release years. */
  readonly statsTasteHistory: (now: number) => Effect.Effect<StatsTasteHistory, LibraryStoreError>;
  /** What Genres in 12 months is worked out from; pass the Fix songs online setting. */
  readonly genreMonthsHistory: (
    now: number,
    includeStreamedGenres: boolean,
  ) => Effect.Effect<GenreMonthsHistory, LibraryStoreError>;
  /** The Library's songs with a file that were never heard, by title. */
  readonly neverPlayedSongs: Effect.Effect<readonly number[], LibraryStoreError>;
  readonly creditedPlayTotals: (
    window: StatsWindow,
  ) => Effect.Effect<readonly CreditedPlayTotals[], LibraryStoreError>;
  /**
   * What the kept play totals owe (#1349: an upgrade's history, a changed
   * Library's credits) as steps for the scheduler's slices, each one
   * transaction at most; done once nothing is owed. A step's failure is
   * thrown from the steps.
   */
  readonly keptTotalsSteps: Effect.Effect<Generator<void, true>>;
  /**
   * The whole history's listening summed in one row, from the all-time play
   * totals (`play_totals`); Core's `summedListeningTotals` reads it.
   */
  readonly listeningSums: Effect.Effect<ListeningSums, LibraryStoreError>;
  /** Legacy whole-history quarter sums, retained as a semantic control; UI uses bounded pages. */
  readonly countedListening: Effect.Effect<readonly CountedListening[], LibraryStoreError>;
  /** At most 512 raw events per indexed read, with Core's historical quarter-hour projection. */
  readonly countedListeningPage: (
    after: number,
    window?: StatsWindow,
  ) => Effect.Effect<CountedListeningPage, LibraryStoreError>;
  /** Library tags and cached streamed answers by ranking id; pass the Fix songs online setting. */
  readonly songGenres: (
    ids: readonly (number | string)[],
    includeStreamedGenres?: boolean,
  ) => Effect.Effect<readonly RecapSongGenre[], LibraryStoreError>;
  /**
   * When each of these artists had their first counted play ever, deleted
   * songs included, in no order; artists never played are left out.
   */
  readonly artistFirstPlays: (
    ids: readonly number[],
  ) => Effect.Effect<readonly ArtistFirstPlay[], LibraryStoreError>;
  /**
   * What [artistId]'s page needs for its stats block (Core's `artistStats`),
   * read from that artist's songs and their plays alone: the songs in the
   * library whose credit names them, those songs' all-time listening
   * (deleted songs included) and their counted plays up to [now].
   */
  readonly artistPlays: (
    artistId: number,
    now: number,
  ) => Effect.Effect<ArtistPlays, LibraryStoreError>;
}

/** The listening totals' part of the Library store, over its shared reads and writes. */
export const statsStore = ({
  db,
  attempt,
  attemptStepped,
  keptReads,
  writesNow,
}: LibraryStoreAccess): StatsStore => {
  const playedEntitiesRead = keptReads(
    ({ window, limit, albums }: { window: StatsWindow; limit: number; albums: boolean }) =>
      `${window.from}:${window.to}:${limit}:${albums}`,
    ({ window, limit, albums }) =>
      (db) =>
        playedTotalsRead(db, window, albums, limit, limit),
  );
  const recapRead = keptReads(
    (input: { window: StatsWindow; includeStreamedGenres: boolean }) =>
      `${input.window.from}:${input.window.to}:${input.includeStreamedGenres}`,
    ({ window, includeStreamedGenres }) =>
      (db) =>
        recapPlays(db, window, includeStreamedGenres),
  );
  // Home and Stats can start the same ranking a few ticks apart. Only a running read
  // can absorb that clock skew. A completed sliding window may already have lost a play.
  const JOIN_SKEW_MS = 1_000;
  type TotalsRead = Effect.Effect<PlayedEntityTotals, LibraryStoreError>;
  type Ranking = { read: TotalsRead; period: string; to: number; pending: boolean };
  const playedTotalsCache = new Map<string, Ranking>();
  const memoizedPlayedTotals = (
    window: StatsWindow,
    { albums = Infinity, artists = Infinity }: PlayedEntityLimits = {},
  ): TotalsRead =>
    Effect.gen(function* () {
      // The mix builder and follow suggestions use a separate, open-ended artist window.
      const withAlbums = albums > 0 || window.to !== EVERY_PLAY.to;
      const limit = Math.max(withAlbums ? STATS_SEE_ALL : 0, albums, artists);
      const stamp = writesNow();
      const duration = window.from === null ? "all" : window.to - window.from;
      const period = `${duration}:${stamp}:${withAlbums}:${limit}`;
      const key = `${period}:${window.from}:${window.to}`;
      let ranking = playedTotalsCache.get(key);
      if (ranking === undefined && stamp !== null) {
        for (const running of playedTotalsCache.values()) {
          if (
            running.pending &&
            running.period === period &&
            Math.abs(running.to - window.to) <= JOIN_SKEW_MS
          ) {
            ranking = running;
            break;
          }
        }
      }
      if (ranking === undefined) {
        const read = attemptStepped(
          withAlbums ? "sum up played albums and artists" : "sum up played artists",
          PLAY_TOTALS_FALLBACK,
          playedEntitiesRead({ window, limit, albums: withAlbums }),
          playedTotalsSteps,
        );
        // Publish before starting. A failed or interrupted read must never block a retry.
        const shared: TotalsRead = yield* Effect.cached(
          Effect.onExit(read, (exit) =>
            Effect.sync(() => {
              const current = playedTotalsCache.get(key);
              if (current?.read !== shared) return;
              if (Exit.isSuccess(exit)) current.pending = false;
              else playedTotalsCache.delete(key);
            }),
          ),
        );
        ranking = { read: shared, period, to: window.to, pending: true };
      }
      // A join is not a result for the joining window. Keep only the original exact key.
      if (stamp !== null && ranking.to === window.to) {
        playedTotalsCache.delete(key);
        playedTotalsCache.set(key, ranking);
        if (playedTotalsCache.size > 8)
          playedTotalsCache.delete(playedTotalsCache.keys().next().value!);
      }
      const result = yield* ranking.read;
      return {
        albums: albums < result.albums.length ? result.albums.slice(0, albums) : result.albums,
        artists:
          artists < result.artists.length ? result.artists.slice(0, artists) : result.artists,
      };
    });

  return {
    countedPlays: (ids) =>
      attempt("read the songs' counted plays", (db) => selectCountedPlays(db, ids)),
    songCountedPlays: (trackIds) =>
      attempt("read the songs' counted plays", (db) => songCountedPlays(db, trackIds)),

    trackPlayTotals: (window, trackIds) =>
      attempt("sum up song plays", (db) => trackPlayTotals(db, window, trackIds)),

    songPlayTotals: (window, limit) =>
      attempt("sum up song plays", (db) => songPlayTotals(db, window, limit)),
    genreSongCounts: (window) => attempt("sum up genre plays", (db) => genreSongCounts(db, window)),
    statsSongPlays: (window) =>
      attempt("read each song's plays", (db) => statsSongPlays(db, window)),
    statsHabitsInput: (now) => attempt("read the year's plays", (db) => statsHabitsInput(db, now)),
    habitHourPlays: (cell, now) =>
      attempt("read an hour's plays", (db) => habitHourPlays(db, cell, now)),
    shownSongs: (ids) => attempt("read the listed songs", (db) => shownSongs(db, ids)),

    statsListening: (period, now) =>
      attempt("sum up time listened", (db) => statsListeningInput(db, period, now)),
    firstListedPlay: attempt("read the first play", firstListedPlay),

    // While the kept totals settle these sum the history: the summing runs in steps.
    playedEntityTotals: memoizedPlayedTotals,
    playedArtistTotals: (window, limit) =>
      Effect.map(
        memoizedPlayedTotals(window, { albums: 0, artists: limit }),
        (totals) => totals.artists,
      ),
    rankedSongArtists: (window, songs) =>
      Effect.map(
        attemptStepped(
          "sum up the songs' artists",
          PLAY_TOTALS_FALLBACK,
          (db) => rankedSongArtistsRead(db, window, songs),
          playedTotalsSteps,
        ),
        (totals) => totals.artists,
      ),
    keptArtistSongs: attempt("read the artists of kept songs", (db) => keptArtistSongs(db)),
    playedArtistSongs: (artistId, now) =>
      attemptStepped(
        "read the artist listening",
        LIBRARY_READ_REPLAY,
        (db) => playedArtistSongsRead(db, artistId, now),
        (read) => playedArtistSongsSteps(read, artistId, now),
      ),
    recapPlays: (window, includeStreamedGenres = true) =>
      attempt("sum up a Recap's plays", recapRead({ window, includeStreamedGenres })),
    discoveryPlays: (window) =>
      attempt("read Discovery's plays", (db) => discoveryPlays(db, window)),
    playedReleases: (window) =>
      attempt("read when the songs heard came out", (db) => playedReleases(db, window)),
    statsTasteHistory: (now) =>
      attempt("read Taste and Library's plays", (db) => statsTasteHistory(db, now)),
    genreMonthsHistory: (now, includeStreamedGenres) =>
      attempt("read the genres by month", (db) =>
        genreMonthsHistory(db, now, includeStreamedGenres),
      ),
    neverPlayedSongs: attempt("read the songs never played", neverPlayedSongs),
    creditedPlayTotals: (window) =>
      attempt("sum up album and artist plays", (db) => creditedPlayTotals(db, window)),
    keptTotalsSteps: Effect.sync(() => keptTotalsSteps(db, KEPT_TOTALS_STEP)),

    listeningSums: attempt("sum up listening", (db) => listeningSums(db)),

    countedListeningPage: (after, window) =>
      attempt(
        "read counted listening page",
        (db) => countedListeningPage(db, after, window),
        (page) => page.rows.length,
      ),
    countedListening: attempt("sum up counted listening", (db) => countedListening(db)),
    songGenres: (ids, includeStreamedGenres = true) =>
      attempt("read the songs' genres", (db) => songGenres(db, ids, includeStreamedGenres)),

    artistFirstPlays: (ids) =>
      attempt("read the artists' first plays", (db) => artistFirstPlays(db, ids)),

    artistPlays: (artistId, now) =>
      attempt(
        "sum up the artist's plays",
        (db) => artistPlays(db, artistId, now),
        (result) => result.songIds.length + result.listening.length + result.songPlays.length,
      ),
  };
};
