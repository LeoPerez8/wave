import { listSongs, trackDetails, artworkPalette } from "@wave/client/db/libraryQueries";
import {
  songHasFile,
  type LibraryLookupSong,
  type PlayableSongRow,
  type SongRow,
  type TrackDetails,
  type PlayingSongAnswer,
  type PlayingSongTarget,
} from "@wave/client";
import type {
  ArtworkPalette,
  PublicOrbitTrack,
  ShuffleSong,
  YtSong,
  LibrarySongSort,
  YtAlbumSong,
} from "@wave/core";
import {
  selectMatchingSong,
  selectMatchingSongs,
  selectSongsWritten,
} from "@wave/client/db/matchingSong";
import { selectNowPlayingSong } from "@wave/client/db/nowPlayingSong";
import * as Effect from "effect/Effect";
import {
  countAutoFixed,
  keepFailedFix,
  keepFixAttempts,
  selectAutoFixSongs,
  type FailedFix,
  type LookedUp,
} from "@wave/client/db/fixAttempts";
import {
  endGenreChange,
  failGenreChange,
  selectUpdatedGenres,
  startGenreChange,
  startGenreUndo,
  unsettledGenreChanges,
  type UnsettledGenreChange,
  type UpdatedGenre,
} from "@wave/client/db/genreChanges";
import { artworkSteps, readArtwork, forgetArtwork } from "@wave/client/db/artworkExpiry";
import { songArtwork } from "@wave/client/db/songArtwork";
import { heldShuffleSongs, shuffleSongs } from "@wave/client/db/shuffleSongs";
import {
  selectPartyFiles,
  selectLibraryLookupSongs,
  selectLibraryHealthSongs,
  selectLibrarySongs,
  selectPlayableSongs,
  selectSongGenres,
  selectSongWithVideo,
  selectOrbitTracks,
  selectRecordingTracks,
  selectVideoIds,
  selectRecordingKeys,
  type SongGenres,
} from "@wave/client/db/tracks";
import { localStoragePage } from "@wave/client/db/localStorage";
import { streamedSongsRead, streamedSongsSteps } from "@wave/client/db/streamedSongs";
import {
  selectSongFindTexts,
  selectSongOrder,
  selectSongSummaries,
  selectSongsWithIds,
  selectSongsWithVideos,
  type FindTextsSlice,
  type SongOrder,
  type SongSummary,
} from "@wave/client/db/songOrder";
import {
  LIBRARY_READ_REPLAY,
  type LibraryStoreAccess,
  type LibraryStoreError,
} from "./libraryStoreAccess.ts";
import { libraryRows, libraryRowsMark } from "./libraryRows.ts";

/**
 * The song list as last read, with the writes it was read after (#1588): Home's mix inputs
 * take it while nothing was written since, rather than read every song again. One per store:
 * `listSongs` keeps it and the mixes read it.
 */
export const lastSongList = () => {
  let songList: { readonly at: string; readonly songs: readonly SongRow[] } | null = null;
  return {
    keep: (list: typeof songList) => {
      songList = list;
    },
    kept: () => songList,
  };
};

export type LastSongList = ReturnType<typeof lastSongList>;

/** The Library store's songs: the song list, songs by id, video or recording, and what a playing one shows. */
export interface SongStore {
  /** The streamed recording's Library row, including missing songs, without a Library read. */
  readonly matchingSong: (song: YtSong) => Effect.Effect<SongRow | null, LibraryStoreError>;
  /** Each of [songs]' `matchingSong`, in their order, in one read (a mix build's radio songs). */
  readonly matchingSongs: (
    songs: readonly YtSong[],
  ) => Effect.Effect<readonly (SongRow | null)[], LibraryStoreError>;
  readonly partyFiles: Effect.Effect<ReturnType<typeof selectPartyFiles>, LibraryStoreError>;
  readonly listSongs: Effect.Effect<readonly SongRow[], LibraryStoreError>;
  /**
   * Library › Songs in [sort] as Track ids, with its A–Z spine and its
   * missing songs, without the rows' details (`songSummaries` reads those
   * for the rows on screen).
   */
  readonly listSongOrder: (sort: LibrarySongSort) => Effect.Effect<SongOrder, LibraryStoreError>;
  /** What finds the next stretch of the Library's songs after the Track [after] (from the first without one). */
  readonly songFindTexts: (
    after: number | null,
  ) => Effect.Effect<FindTextsSlice, LibraryStoreError>;
  /** What the Songs list's rows of [ids] show, in that order; ids gone are left out. */
  readonly songSummaries: (
    ids: readonly number[],
  ) => Effect.Effect<readonly SongSummary[], LibraryStoreError>;
  /**
   * The full song rows of [ids], missing songs included, in that order, for
   * what acts on them (a menu, a selection); ids gone are left out.
   */
  readonly songsWithIds: (
    ids: readonly number[],
  ) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
  /** The songs of exactly this title and artist credit (`db/matchingSong.ts`). */
  readonly songsWritten: (names: {
    readonly title: string;
    readonly artist: string;
  }) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
  /**
   * Every song with what a lyrics and genre lookup sends, its genre and
   * whether it has lyrics, for the whole-Library run.
   */
  readonly listLibraryLookupSongs: Effect.Effect<readonly LibraryLookupSong[], LibraryStoreError>;
  readonly localStorageUsage: Effect.Effect<
    NonNullable<ReturnType<typeof localStoragePage>>,
    LibraryStoreError
  >;
  /** Every Library file as Library health counts it (Core's `libraryHealth`). */
  readonly listLibraryHealthSongs: Effect.Effect<
    ReturnType<typeof selectLibraryHealthSongs>,
    LibraryStoreError
  >;
  /** The Library files [ids] as Library health counts them: songs a Fix Songs run just wrote. */
  readonly libraryHealthSongsWithIds: (
    ids: readonly number[],
  ) => Effect.Effect<ReturnType<typeof selectLibraryHealthSongs>, LibraryStoreError>;
  /** The Library's files, or those with [ids], as a batch of automatic fixes weighs them. */
  readonly autoFixSongs: (
    ids?: readonly number[],
  ) => Effect.Effect<ReturnType<typeof selectAutoFixSongs>, LibraryStoreError>;
  /** Keeps what a fix looked up of a file, found or not. */
  readonly keepFixAttempts: (lookedUp: LookedUp) => Effect.Effect<void, LibraryStoreError>;
  /** Keeps what a fix failed at of a file. */
  readonly keepFailedFix: (failed: FailedFix) => Effect.Effect<void, LibraryStoreError>;
  /** How many songs Wave fixed on its own after [since]. */
  readonly autoFixedSince: (since: number) => Effect.Effect<number, LibraryStoreError>;
  /** The genres Wave replaced on its own, newest first. */
  readonly updatedGenres: Effect.Effect<readonly UpdatedGenre[], LibraryStoreError>;
  /** Keeps a genre about to be replaced; false when it isn't what is offered any more. */
  readonly startGenreChange: (
    change: Parameters<typeof startGenreChange>[1],
  ) => Effect.Effect<boolean, LibraryStoreError>;
  readonly endGenreChange: (
    trackId: number,
    state: "replaced" | "undone",
  ) => Effect.Effect<void, LibraryStoreError>;
  readonly failGenreChange: (
    trackId: number,
    at: number,
    why: "failed" | "kept",
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Undo starts: what to write back into which file, or null. */
  readonly startGenreUndo: (
    trackId: number,
  ) => Effect.Effect<ReturnType<typeof startGenreUndo>, LibraryStoreError>;
  /** The genre changes a killed process left halfway. */
  readonly unsettledGenreChanges: Effect.Effect<readonly UnsettledGenreChange[], LibraryStoreError>;
  /**
   * The songs whose genre tag has several values, with every value (the
   * Library files them under the first): what Genre mixes count.
   */
  readonly listSongGenres: Effect.Effect<readonly SongGenres[], LibraryStoreError>;
  /**
   * The songs with these ids that can play, for the queue, in no particular
   * order; ids no longer indexed, and missing songs, are left out.
   */
  readonly songsByIds: (
    ids: readonly number[],
  ) => Effect.Effect<readonly PlayableSongRow[], LibraryStoreError>;
  /** The Library's songs with these ids, missing songs included, in no particular order: a ranking's. */
  readonly librarySongs: (
    ids: readonly number[],
  ) => Effect.Effect<readonly SongRow[], LibraryStoreError>;
  /** The YouTube video id each of the songs [ids] was downloaded from, by song id (those with one). */
  readonly videoIds: (
    ids: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, string>, LibraryStoreError>;
  /**
   * The recording key of each of the songs [ids] (Core's `recordingKey`), by song id, those
   * keyed: what a song taken out of a smart playlist goes by (`selectRecordingKeys`).
   */
  readonly recordingKeys: (
    ids: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, string>, LibraryStoreError>;
  /**
   * The song with a file here downloaded from the YouTube video [videoId]
   * (a song link's Library copy), or null.
   */
  readonly songWithVideo: (videoId: string) => Effect.Effect<SongRow | null, LibraryStoreError>;
  /**
   * The Library's song of each recording key (Core's `recordingKey`), by
   * key, one with a file first; keys it lacks are left out. Another
   * account's orbit names its songs so (`db/tracks.ts#selectRecordingTracks`).
   */
  readonly recordingTracks: (
    keys: readonly string[],
  ) => Effect.Effect<
    ReadonlyMap<string, { readonly id: number; readonly playable: boolean }>,
    LibraryStoreError
  >;
  /**
   * What the account's public orbit names each of the songs [ids] by, by
   * song id (Core's `publicOrbitSummary`; `db/tracks.ts#selectOrbitTracks`).
   */
  readonly orbitTracks: (
    ids: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, PublicOrbitTrack>, LibraryStoreError>;
  /** Downloaded Library copies of [videoIds], in one read, by video id. */
  readonly songsWithVideos: (
    videoIds: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, SongRow>, LibraryStoreError>;
  /**
   * Each of the Library songs among [trackIds]' primary artist, genre and
   * album, by track id (those the Library has): what Even Shuffle orders by. Taken from the
   * lists in memory (`libraryRows`), reading only the songs they don't have or have out of date.
   */
  readonly shuffleSongs: (
    trackIds: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, ShuffleSong>, LibraryStoreError>;
  /** The playing track's links and artwork palette, for Now Playing; null once it's gone. */
  readonly nowPlayingSong: (
    target: PlayingSongTarget,
  ) => Effect.Effect<PlayingSongAnswer, LibraryStoreError>;
  readonly trackDetails: (id: number) => Effect.Effect<TrackDetails | null, LibraryStoreError>;
  /** A cover's colours by its artwork path, for the page-top gradient; null when none are known. */
  readonly artworkPalette: (
    path: string,
  ) => Effect.Effect<ArtworkPalette | null, LibraryStoreError>;
  readonly artworkReferences: (
    since: number,
  ) => Effect.Effect<
    ReturnType<typeof artworkSteps> extends Generator<void, infer A> ? A : never,
    LibraryStoreError
  >;
  readonly forgetArtwork: (
    covers: string[],
    since: number,
  ) => Effect.Effect<void, LibraryStoreError>;
  readonly visibleArtwork: (
    input: Parameters<typeof songArtwork>[1],
  ) => Effect.Effect<ReturnType<typeof songArtwork>, LibraryStoreError>;
  /** The streamed songs [videoIds] as their latest plays had them, by video id. */
  readonly streamedSongsByIds: (
    videoIds: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, YtAlbumSong>, LibraryStoreError>;
}

/** What the lists in memory know of [trackIds] (`heldShuffleSongs`); nothing when they can't tell. */
const shuffleSongsInMemory = (
  db: LibraryStoreAccess["db"],
  trackIds: readonly string[],
): ReturnType<typeof heldShuffleSongs> => {
  const held = libraryRows();
  if (held === null) return { known: new Map(), missing: trackIds };
  const marked = <Row extends object>(rows: readonly Row[]) => ({
    rows,
    mark: libraryRowsMark(rows),
  });
  try {
    return heldShuffleSongs(db, trackIds, marked(held.songs), marked(held.artists));
  } catch {
    return { known: new Map(), missing: trackIds };
  }
};

/** The songs' part of the Library store, over its shared reads and writes. */
export const songStore = (
  { db, attempt, attemptStepped, markedList, writeAttempt, writesNow }: LibraryStoreAccess,
  songList: LastSongList,
): SongStore => {
  return {
    matchingSong: (song) => attempt("read matching song", (db) => selectMatchingSong(db, song)),
    matchingSongs: (songs) =>
      attempt("read matching songs", (db) => selectMatchingSongs(db, songs)),
    partyFiles: attempt("read the local party catalogue", selectPartyFiles),
    listSongs: Effect.suspend(() => {
      const at = writesNow();
      return Effect.tap(markedList(attempt("list songs", (db) => listSongs(db))), (songs) =>
        Effect.sync(() => {
          songList.keep(at === null ? null : { at, songs });
        }),
      );
    }),

    listSongOrder: (sort) =>
      attempt(
        "order songs",
        (db) => selectSongOrder(db, sort),
        (result) => result.ids.length,
      ),

    songFindTexts: (after) =>
      attempt(
        "read songs to find",
        (db) => selectSongFindTexts(db, after),
        (result) => result.texts.length,
      ),

    songSummaries: (ids) => attempt("read songs", (db) => selectSongSummaries(db, ids)),

    songsWithIds: (ids) => attempt("read songs", (db) => selectSongsWithIds(db, ids)),

    songsWritten: (names) => attempt("read songs", (db) => selectSongsWritten(db, names)),

    listLibraryLookupSongs: attempt("list songs to look up", (db) => selectLibraryLookupSongs(db)),

    // Only the writer owns the temporary counters. Replays use separate read connections.
    localStorageUsage: Effect.gen(function* () {
      const page = writeAttempt("measure local songs", () => localStoragePage(db));
      let usage = yield* page;
      while (usage === null) {
        yield* Effect.sleep(1);
        usage = yield* page;
      }
      return usage;
    }),

    listLibraryHealthSongs: attempt("count Library health", (db) => selectLibraryHealthSongs(db)),

    libraryHealthSongsWithIds: (ids) =>
      attempt("count Library health again", (db) => selectLibraryHealthSongs(db, ids)),

    autoFixSongs: (ids) =>
      attempt("read the songs to fix on Wave's own", (db) => selectAutoFixSongs(db, ids)),
    keepFixAttempts: (lookedUp) =>
      writeAttempt("keep what Fix Songs looked up", () => keepFixAttempts(db, lookedUp)),
    keepFailedFix: (failed) =>
      writeAttempt("keep a fix that failed", () => keepFailedFix(db, failed)),
    autoFixedSince: (since) =>
      attempt("count the songs Wave fixed", (db) => countAutoFixed(db, since)),
    updatedGenres: attempt("list the genres Wave replaced", (db) => selectUpdatedGenres(db)),
    startGenreChange: (change) =>
      writeAttempt("keep a genre before replacing it", () => startGenreChange(db, change)),
    endGenreChange: (trackId, state) =>
      writeAttempt("keep how a genre change ended", () => endGenreChange(db, trackId, state)),
    failGenreChange: (trackId, at, why) =>
      writeAttempt("rest a genre that wasn't replaced", () =>
        failGenreChange(db, trackId, at, why),
      ),
    startGenreUndo: (trackId) =>
      writeAttempt("start undoing a genre", () => startGenreUndo(db, trackId)),
    unsettledGenreChanges: attempt("read genre changes left halfway", (db) =>
      unsettledGenreChanges(db),
    ),

    listSongGenres: attempt("list song genres", (db) => selectSongGenres(db)),

    nowPlayingSong: (target) =>
      attempt("read the Now Playing song", (db) => selectNowPlayingSong(db, target)),

    trackDetails: (id) => attempt("read the playing track", (db) => trackDetails(db, id)),
    artworkPalette: (path) => attempt("read a cover's colours", (db) => artworkPalette(db, path)),

    songsByIds: (ids) =>
      attempt("read queued songs", (db) => selectPlayableSongs(db, ids).filter(songHasFile)),
    librarySongs: (ids) => attempt("read a ranking's songs", (db) => selectLibrarySongs(db, ids)),
    videoIds: (ids) => attempt("read the songs' video ids", (db) => selectVideoIds(db, ids)),
    recordingKeys: (ids) =>
      attempt("read the songs' recording keys", (db) => selectRecordingKeys(db, ids)),
    songWithVideo: (videoId) =>
      attempt("read the song of a video", (db) => {
        const id = selectSongWithVideo(db, videoId);
        return id === null ? null : (selectSongsWithIds(db, [id])[0] ?? null);
      }),
    songsWithVideos: (videoIds) =>
      attempt("read the songs of videos", (db) => selectSongsWithVideos(db, videoIds)),
    recordingTracks: (keys) =>
      attempt("read the songs of recordings", (db) => selectRecordingTracks(db, keys)),
    orbitTracks: (ids) =>
      attempt("read the public orbit's songs", (db) => selectOrbitTracks(db, ids)),
    shuffleSongs: (trackIds) =>
      Effect.suspend(() => {
        const { known, missing } = shuffleSongsInMemory(db, trackIds);
        if (missing.length === 0) return Effect.succeed(known);
        return Effect.map(
          attempt("read the songs' artists, genres and albums", (db) => shuffleSongs(db, missing)),
          (read) => new Map([...known, ...read]),
        );
      }),

    artworkReferences: (since) =>
      attemptStepped(
        "collect artwork references",
        LIBRARY_READ_REPLAY,
        (db) => readArtwork(db, since),
        artworkSteps,
      ),
    forgetArtwork: (covers, since) =>
      writeAttempt("forget unused artwork", () => forgetArtwork(db, covers, since)),
    visibleArtwork: (input) => attempt("read visible artwork", (db) => songArtwork(db, input)),
    streamedSongsByIds: (videoIds) =>
      attemptStepped(
        "read streamed songs",
        LIBRARY_READ_REPLAY,
        (db) => streamedSongsRead(db, videoIds),
        ({ wanted, rows, snapshotSongs }) => streamedSongsSteps(wanted, rows, snapshotSongs),
      ),
  };
};
