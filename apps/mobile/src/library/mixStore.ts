import type { MixPlaylistEntry } from "@wave/core";
import {
  mixCreditPage,
  mixPlaylistedPage,
  mixStreamedPlaysPage,
  mixCreditNamesPage,
  mixSongsPage,
  mixArtistsPage,
  mixHistoryPage,
  mixSongs,
  mixArtists,
  mixSongsInOrder,
  mixSongsOfList,
  mixArtistsInOrder,
  mixPlayTotals,
  mixPlayedRecordingKeys,
  mixCredits,
  mixStreamedPlays,
  mixCreditNames,
  mixPlaylisted,
  mixPlayTotalsOf,
  mixPlayedRecordingKeysOf,
  mixCreditsOf,
  mixPlaylistedRowsOf,
} from "@wave/client/db/mixInputs";
import * as Effect from "effect/Effect";
import { playedRecordingKeys } from "@wave/client/db/playHistory";
import { knownVideoRows, selectKnownAmong, selectPlaylistedSongs } from "@wave/client/db/mixKnown";
import { uniqueVideosSteps } from "@wave/client/db/videoPages";
import {
  LIBRARY_READ_REPLAY,
  type LibraryStoreAccess,
  type LibraryStoreError,
} from "./libraryStoreAccess.ts";
import type { LastSongList } from "./songStore.ts";

/** The Library store's inputs to Home's mixes: songs, artists, plays, credits and playlist entries, and what the owner knows. */
export interface MixStore {
  /** The recording key of every song ever played (Core's `recordingKey`), files gone or not. */
  readonly playedRecordingKeys: Effect.Effect<readonly string[], LibraryStoreError>;
  /** The playlists' entries that aren't Library songs, with when each was added (Home's mixes). */
  readonly playlistedSongs: Effect.Effect<readonly MixPlaylistEntry[], LibraryStoreError>;
  /**
   * The videos of the songs streamed, in a playlist, or downloaded and
   * played or in a playlist: a mix's re-blend leaves its new songs among
   * them out (Core's `discoverMixKeep`).
   */
  readonly knownVideos: Effect.Effect<readonly string[], LibraryStoreError>;
  /**
   * Which of [videoIds] are among `knownVideos`, each once: the hits only,
   * each source asked through its index for just these (#1583).
   */
  readonly knownAmong: (
    videoIds: readonly string[],
  ) => Effect.Effect<readonly string[], LibraryStoreError>;
  /** A page of the streamed plays' kept totals (`streamed_totals`), by rowid. */
  readonly mixStreamedPlaysPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof mixStreamedPlaysPage>, LibraryStoreError>;
  /** A page of the Library's credits as written, by track id, to split streamed credits with. */
  readonly mixCreditNamesPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof mixCreditNamesPage>, LibraryStoreError>;
  readonly mixPlaylistedPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof mixPlaylistedPage>, LibraryStoreError>;
  readonly mixCreditPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof mixCreditPage>, LibraryStoreError>;
  readonly mixSongsPage: (
    after: number,
    options?: { readonly genres?: boolean },
  ) => Effect.Effect<ReturnType<typeof mixSongsPage>, LibraryStoreError>;
  readonly mixArtistsPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof mixArtistsPage>, LibraryStoreError>;
  readonly mixHistoryPage: (
    after: number,
  ) => Effect.Effect<ReturnType<typeof mixHistoryPage>, LibraryStoreError>;
  /**
   * Home's mix build reads each source whole, one read a source, off the JS
   * thread (#1351): the same rows, in the same order, as all of its pages.
   */
  readonly mixSongs: Effect.Effect<ReturnType<typeof mixSongs>, LibraryStoreError>;
  readonly mixArtists: Effect.Effect<ReturnType<typeof mixArtists>, LibraryStoreError>;
  /**
   * `mixSongs` and `mixArtists` in the song list's and the artist list's orders, ordered by
   * SQLite (#1588): Home's mix inputs take them as they come.
   */
  readonly mixSongsInOrder: Effect.Effect<ReturnType<typeof mixSongsInOrder>, LibraryStoreError>;
  readonly mixArtistsInOrder: Effect.Effect<
    ReturnType<typeof mixArtistsInOrder>,
    LibraryStoreError
  >;
  /** Each Library song's counted plays started by [now], summed (`mixHistoryPage`'s rows). */
  readonly mixPlayTotals: (
    now: number,
  ) => Effect.Effect<ReturnType<typeof mixPlayTotals>, LibraryStoreError>;
  /** The recording keys of the Library songs' plays, each once. */
  readonly mixPlayedRecordingKeys: Effect.Effect<readonly string[], LibraryStoreError>;
  readonly mixCredits: Effect.Effect<ReturnType<typeof mixCredits>, LibraryStoreError>;
  readonly mixStreamedPlays: Effect.Effect<ReturnType<typeof mixStreamedPlays>, LibraryStoreError>;
  readonly mixCreditNames: Effect.Effect<readonly string[], LibraryStoreError>;
  readonly mixPlaylisted: Effect.Effect<ReturnType<typeof mixPlaylisted>, LibraryStoreError>;
  /**
   * What a kept mix build reads again after a write (#1553): the plays of
   * the songs played, the entries of the playlists edited (null: every one).
   */
  readonly mixPlayTotalsOf: (
    now: number,
    trackIds: readonly number[],
  ) => Effect.Effect<ReturnType<typeof mixPlayTotalsOf>, LibraryStoreError>;
  readonly mixPlayedRecordingKeysOf: (
    trackIds: readonly number[],
  ) => Effect.Effect<readonly string[], LibraryStoreError>;
  readonly mixCreditsOf: (
    trackIds: readonly number[],
  ) => Effect.Effect<ReturnType<typeof mixCreditsOf>, LibraryStoreError>;
  readonly mixPlaylistedRowsOf: (
    playlistIds: readonly number[] | null,
  ) => Effect.Effect<ReturnType<typeof mixPlaylistedRowsOf>, LibraryStoreError>;
}

/** The mixes' part of the Library store, over its shared reads and writes. */
export const mixStore = (
  { attempt, attemptStepped, writesNow }: LibraryStoreAccess,
  songList: LastSongList,
): MixStore => {
  return {
    playedRecordingKeys: attempt("read the songs played", (db) => playedRecordingKeys(db)),

    playlistedSongs: attempt("read the playlists' songs", (db) => selectPlaylistedSongs(db)),

    knownVideos: attemptStepped(
      "read the videos the owner knows",
      LIBRARY_READ_REPLAY,
      (db) => knownVideoRows(db),
      uniqueVideosSteps,
    ),
    knownAmong: (videoIds) =>
      attempt("read which videos the owner knows", (db) => selectKnownAmong(db, videoIds)),

    mixStreamedPlaysPage: (after) =>
      attempt("read a mix streamed plays page", (db) => mixStreamedPlaysPage(db, after)),
    mixCreditNamesPage: (after) =>
      attempt("read a mix credit names page", (db) => mixCreditNamesPage(db, after)),
    mixPlaylistedPage: (after) =>
      attempt("read a mix playlist page", (db) => mixPlaylistedPage(db, after)),
    mixCreditPage: (after) => attempt("read a mix credit page", (db) => mixCreditPage(db, after)),
    mixSongsPage: (after, options) =>
      attempt("read a mix song page", (db) => mixSongsPage(db, after, options)),
    mixArtistsPage: (after) => attempt("read a mix artist page", (db) => mixArtistsPage(db, after)),
    mixHistoryPage: (after) =>
      attempt("read a mix history page", (db) => mixHistoryPage(db, after)),
    mixSongs: attempt("read Home's mix songs", (db) => mixSongs(db)),
    mixArtists: attempt("read Home's mix artists", (db) => mixArtists(db)),
    mixSongsInOrder: Effect.suspend(() => {
      const list = songList.kept();
      return list !== null && list.at === writesNow()
        ? attempt("read Home's mix song genres", (db) =>
            mixSongsOfList(db, list.songs as Parameters<typeof mixSongsOfList>[1]),
          )
        : attempt("read Home's mix songs by title", (db) => mixSongsInOrder(db));
    }),
    mixArtistsInOrder: attempt("read Home's mix artists by name", (db) => mixArtistsInOrder(db)),
    mixPlayTotals: (now) => attempt("read Home's mix play totals", (db) => mixPlayTotals(db, now)),
    mixPlayedRecordingKeys: attempt("read Home's mix played recordings", (db) =>
      mixPlayedRecordingKeys(db),
    ),
    mixCredits: attempt("read Home's mix credits", (db) => mixCredits(db)),
    mixStreamedPlays: attempt("read Home's mix streamed plays", (db) => mixStreamedPlays(db)),
    mixCreditNames: attempt("read Home's mix credit names", (db) => mixCreditNames(db)),
    mixPlaylisted: attempt("read Home's mix playlist entries", (db) => mixPlaylisted(db)),
    mixPlayTotalsOf: (now, trackIds) =>
      attempt("read Home's mix play totals of songs", (db) => mixPlayTotalsOf(db, now, trackIds)),
    mixPlayedRecordingKeysOf: (trackIds) =>
      attempt("read Home's mix played recordings of songs", (db) =>
        mixPlayedRecordingKeysOf(db, trackIds),
      ),
    mixCreditsOf: (trackIds) =>
      attempt("read Home's mix credits of songs", (db) => mixCreditsOf(db, trackIds)),
    mixPlaylistedRowsOf: (playlistIds) =>
      attempt("read Home's mix playlist entries of playlists", (db) =>
        mixPlaylistedRowsOf(db, playlistIds),
      ),
  };
};
