import type { SongRow } from "@wave/client";
import {
  type MadeForYouListening,
  type MadeForYouThrowbacks,
  type PlayContext,
  type ReleaseKeySong,
  type SmartSong,
  type SmartValueName,
  throwbackWindows,
} from "@wave/core";
import * as Effect from "effect/Effect";
import {
  homeAdded,
  homeFavorites,
  homePlaysRead,
  homePlaysSteps,
  homeSections,
  type HomePlays,
  type HomeSections,
} from "@wave/client/db/playHistory";
import { contextSongs, type RecentSong } from "@wave/client/db/recentlyPlayed";
import {
  albumsSongs,
  madeForYouListening,
  madeForYouRows,
  oldestCountedPlayAt,
  smartPlaylistFacts,
  songsAddedSince,
  throwbackPlays,
} from "@wave/client/db/madeForYou";
import { smartRuleNames, smartSongTags, type SmartSongTags } from "@wave/client/db/smartRuleValues";
import { selectPlayableSongIds, selectSongArtists, type TrackScope } from "@wave/client/db/tracks";
import {
  PLAY_TOTALS_FALLBACK,
  type LibraryStoreAccess,
  type LibraryStoreError,
} from "./libraryStoreAccess.ts";

/** The Library store's Home sections and what Made for You picks from. */
export interface HomeStore {
  /** The Library's songs added at [from] or later: what Just arrived reads (`songsAddedSince`). */
  readonly songsAddedSince: (from: number) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
  /**
   * The songs with a file of each of [albumIds], in album order: what New
   * releases for you plays of a release the Library has (`albumsSongs`).
   */
  readonly albumsSongs: (
    albumIds: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, readonly SongRow[]>, LibraryStoreError>;
  /**
   * The listening of the Library songs Forgotten favorites or Never played can pick
   * (`madeForYouListening`): one light row each, the song's counted totals as Stats keeps them.
   */
  readonly madeForYouListening: (
    today: number,
    forgottenBefore: number,
  ) => Effect.Effect<readonly MadeForYouListening[], LibraryStoreError>;
  /**
   * Every Library song's light row with its length (`smartPlaylistFacts`), [today] being local
   * midnight: what a smart playlist with the owner's rules picks from, its keys aside; with
   * [names], each song's title, artist and album for the release dates the owner typed.
   */
  readonly smartPlaylistFacts: (
    today: number,
    names?: boolean,
  ) => Effect.Effect<readonly (SmartSong & Partial<ReleaseKeySong>)[], LibraryStoreError>;
  /**
   * Every Library song's genre, album and artists' keys (`smartSongTags`), by id: what the
   * genre, artist and album rules read, which only songs change.
   */
  readonly smartSongTags: () => Effect.Effect<
    ReadonlyMap<number, SmartSongTags>,
    LibraryStoreError
  >;
  /**
   * The names of the Library's genres, artists or albums (`smartRuleNames`): what a genre,
   * artist or album rule's value card lists, its counts worked out from the light rows.
   */
  readonly smartRuleNames: (
    field: "genre" | "artist" | "album",
  ) => Effect.Effect<readonly SmartValueName[], LibraryStoreError>;
  /**
   * Throwbacks' read at [now]: the oldest counted play and the counted plays inside its steps'
   * weeks (Core's `throwbackWindows`), never the whole history (`throwbackPlays`).
   */
  readonly madeForYouThrowbacks: (
    now: number,
  ) => Effect.Effect<MadeForYouThrowbacks, LibraryStoreError>;
  /** The full rows of the Library songs [ids] that Made for you picked (`madeForYouRows`). */
  readonly madeForYouRows: (
    ids: readonly number[],
  ) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
  /** All playable ids, without metadata or history, for Home's random Magic Queue grid. */
  readonly playableSongIds: Effect.Effect<readonly number[], LibraryStoreError>;
  /** The names of the artists each of the songs [ids] credits, by song id, for the same grid. */
  readonly songArtists: (
    ids: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, readonly string[]>, LibraryStoreError>;
  /**
   * The Home tab: Recently Added, Recently Played, Most Played and
   * Favorites, of the songs in [scope] (Auto's: those with a file).
   */
  readonly home: (scope?: TrackScope) => Effect.Effect<HomeSections, LibraryStoreError>;
  /** Home's Recently Added: only songs entering or leaving the library change it. */
  readonly homeAdded: Effect.Effect<Pick<HomeSections, "recentlyAdded">, LibraryStoreError>;
  /** Home's Recently played (the latest plays' contexts) and Most Played (the all-time play totals). */
  readonly homePlays: Effect.Effect<HomePlays, LibraryStoreError>;
  /** Home's Favorites: stars change it. */
  readonly homeFavorites: Effect.Effect<Pick<HomeSections, "favorites">, LibraryStoreError>;
  /** The songs played in the mix [mix], each once, in the order they played: what its Recently played card plays again. */
  readonly contextSongs: (mix: PlayContext) => Effect.Effect<RecentSong[], LibraryStoreError>;
}

/** Home's part of the Library store, over its shared reads and writes. */
export const homeStore = ({ attempt, attemptStepped }: LibraryStoreAccess): HomeStore => {
  return {
    songsAddedSince: (from) =>
      attempt("read the songs added lately", (db) => songsAddedSince(db, from)),
    albumsSongs: (albumIds) =>
      attempt("read the songs of new releases' albums", (db) => albumsSongs(db, albumIds)),
    madeForYouListening: (today, forgottenBefore) =>
      attempt(
        "read Made for you's listening",
        (db) => madeForYouListening(db, today, forgottenBefore),
        (result) => result.length,
      ),
    smartPlaylistFacts: (today, names = false) =>
      attempt(
        "read the songs for smart playlists' rules",
        (db) => smartPlaylistFacts(db, today, names),
        (result) => result.length,
      ),
    smartSongTags: () =>
      attempt(
        "read the songs' keys for smart playlists' rules",
        (db) => smartSongTags(db),
        (result) => result.size,
      ),
    smartRuleNames: (field) =>
      attempt(
        "read the names for a smart playlist rule's values",
        (db) => smartRuleNames(db, field),
        (result) => result.length,
      ),
    madeForYouThrowbacks: (now) =>
      attempt(
        "read Throwbacks' plays",
        (db) => {
          const oldestPlayAt = oldestCountedPlayAt(db);
          return { oldestPlayAt, plays: throwbackPlays(db, throwbackWindows(now, oldestPlayAt)) };
        },
        (result) => result.plays.length,
      ),
    madeForYouRows: (ids) => attempt("read Made for you's songs", (db) => madeForYouRows(db, ids)),

    playableSongIds: attempt("read Home seed ids", (db) => selectPlayableSongIds(db)),
    songArtists: (ids) => attempt("read Home's seeds' artists", (db) => selectSongArtists(db, ids)),

    home: (scope) =>
      attempt(
        "read Home",
        (db) => homeSections(db, scope),
        (result) =>
          result.recentlyAdded.length +
          result.recentlyPlayed.length +
          result.mostPlayed.length +
          result.favorites.length,
      ),
    homeAdded: attempt(
      "read Recently Added",
      (db) => homeAdded(db),
      (result) => result.recentlyAdded.length,
    ),
    homePlays: attemptStepped(
      "read Home's plays",
      PLAY_TOTALS_FALLBACK,
      (db) => homePlaysRead(db),
      homePlaysSteps,
      (result) => result.recentlyPlayed.length + result.mostPlayed.length,
    ),
    homeFavorites: attempt(
      "read Home's favorites",
      (db) => homeFavorites(db),
      (result) => result.favorites.length,
    ),

    contextSongs: (mix) => attempt("read a mix's songs", (db) => contextSongs(db, mix)),
  };
};
