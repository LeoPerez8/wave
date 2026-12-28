import {
  countStreamedReleaseKeys,
  keepReleaseVideos,
  saveReleaseDate,
  saveTypedReleaseDate,
  selectDueStreamedSongs,
  selectUnkeyedReleaseVideos,
} from "@wave/client/db/releaseDates";
import { songStatsInput } from "@wave/client/db/songStats";
import { streamGenres, streamedSongGenres } from "@wave/client/db/streamedGenres";
import { streamGenreHints, withBesideGenres } from "@wave/client/db/genreClassifications";
import {
  confirmedTrackGenre,
  createRadioGenrePass,
  type RadioGenreOptions,
  type RadioGenreProgress,
  type ConfirmedTrackGenreOptions,
  type GenrePass,
} from "@wave/client/genreClassifier";
import {
  selectLikelyGenres,
  selectSongDetails,
  type DetailedSong,
  type SongDetailsRead,
} from "@wave/client/songDetails";
import { startPhoneGenres, type PhoneGenresOptions } from "./phoneGenres";
import type {
  BesideGenre,
  SongDetailGenre,
  SongStatsInput,
  StreamGenres,
  TagLookup,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { LibraryStoreError, type LibraryStoreAccess } from "./libraryStoreAccess.ts";

/** The Library store's song details: the Song Details card's, release dates and streams' genres. */
export interface SongDetailsStore {
  /** What Song Details says of [song]: its genres, plays and file (`selectSongDetails`). */
  readonly songDetails: (song: DetailedSong) => Effect.Effect<SongDetailsRead, LibraryStoreError>;
  /** What [song]'s stats page says of its plays (Core's `songStats`). */
  readonly songStats: (song: DetailedSong) => Effect.Effect<SongStatsInput, LibraryStoreError>;
  /** The genre Song Details says for a song with none stored (`selectLikelyGenres`). */
  readonly likelyGenres: (
    ...of: Parameters<typeof selectLikelyGenres> extends [unknown, ...infer Rest] ? Rest : never
  ) => Effect.Effect<readonly SongDetailGenre[], LibraryStoreError>;
  /**
   * Keeps a found first-release date for a song without one; the song's file (null for a
   * missing song) when it went in, so the date is written there once (`releaseTagDate`).
   */
  readonly saveReleaseDate: (
    id: number,
    date: string,
  ) => Effect.Effect<{ readonly path: string | null } | null, LibraryStoreError>;
  /**
   * Keeps a release date the owner typed as the song's, whatever it had (null clears it, so
   * the lookup can find one again); the song's file (null for a missing song), for the date
   * to replace the file's too (`writeReleaseDateTag`), and the date the index had. Null when the song is gone.
   */
  readonly saveTypedReleaseDate: (
    id: number,
    date: string | null,
  ) => Effect.Effect<ReturnType<typeof saveTypedReleaseDate>, LibraryStoreError>;
  /** A page of the playlists' undated streamed videos whose release answer's key isn't kept yet. */
  readonly unkeyedReleaseVideos: (
    after: string,
  ) => Effect.Effect<ReturnType<typeof selectUnkeyedReleaseVideos>, LibraryStoreError>;
  readonly keepReleaseVideos: (
    rows: Parameters<typeof keepReleaseVideos>[1],
  ) => Effect.Effect<void, LibraryStoreError>;
  /** A page of the playlists' undated streamed songs due for a release lookup. */
  readonly dueStreamedSongs: (
    at: Parameters<typeof selectDueStreamedSongs>[1],
  ) => Effect.Effect<ReturnType<typeof selectDueStreamedSongs>, LibraryStoreError>;
  /** What a release lookup's progress counts of the streamed songs it didn't read. */
  readonly streamedReleaseKeys: (
    at: Parameters<typeof countStreamedReleaseKeys>[1],
  ) => Effect.Effect<ReturnType<typeof countStreamedReleaseKeys>, LibraryStoreError>;
  /** [songs] with the precise genre each has beside its tag, for Magic Queue to weigh. */
  readonly withBesideGenres: <S extends { readonly id: number }>(
    songs: readonly S[],
  ) => Effect.Effect<readonly (S & { readonly besideGenre?: BesideGenre })[], LibraryStoreError>;
  readonly streamedSongGenres: (
    videoIds: readonly string[],
  ) => Effect.Effect<ReturnType<typeof streamedSongGenres>, LibraryStoreError>;
  /** The genre hints of the streams [videoIds], by video id: for the Genre mixes only. */
  readonly streamGenreHints: (
    videoIds: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, readonly string[]>, LibraryStoreError>;
  /**
   * What Magic Queue knows of the streams [videoIds]' genres, by video id (Core's
   * `StreamGenres`): their own, else their classification's hints.
   */
  readonly streamGenres: (
    videoIds: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, StreamGenres>, LibraryStoreError>;
  /**
   * Starts the genre classification's background pass on this phone's Library (#2105): every
   * read and write it makes waits for a free turn (`options.turn`).
   */
  readonly startGenres: (options: Omit<PhoneGenresOptions, "db">) => Effect.Effect<GenrePass>;
  /** Checks the opening radio on free turns. Interrupting the Effect cancels the session's work. */
  readonly classifyRadioGenres: (
    options: Omit<RadioGenreOptions, "signal">,
  ) => Effect.Effect<RadioGenreProgress, LibraryStoreError>;
  /** The genre Fix Songs writes into a file without one (`confirmedTrackGenre`). */
  readonly confirmedGenre: (
    options: Omit<ConfirmedTrackGenreOptions, "db">,
  ) => Effect.Effect<TagLookup<string | null>, LibraryStoreError>;
}

/** The song details' part of the Library store, over its shared reads and writes. */
export const songDetailsStore = ({
  db,
  attempt,
  keptReads,
  writeAttempt,
}: LibraryStoreAccess): SongDetailsStore => {
  // Taken as a read is asked for, not in it: off the JS thread it runs again and must ask the same.
  let now = 0;
  const classifyRadio = createRadioGenrePass(db);
  const detailsRead = keptReads(
    (song: DetailedSong) => JSON.stringify(song),
    (song) => (db) => selectSongDetails(db, song, now),
  );
  const statsRead = keptReads(
    (song: DetailedSong) => JSON.stringify(song),
    (song) => (db) => songStatsInput(db, song, now),
  );
  return {
    songDetails: (song) =>
      Effect.suspend(() => {
        now = Date.now();
        return attempt("read a song's details", detailsRead(song));
      }),
    songStats: (song) =>
      Effect.suspend(() => {
        now = Date.now();
        return attempt("read a song's stats", statsRead(song), (read) => read.own.length);
      }),
    likelyGenres: (...of) =>
      attempt("work out a song's genre", (db) => selectLikelyGenres(db, ...of)),
    saveReleaseDate: (id, date) =>
      writeAttempt("save release date", () => saveReleaseDate(db, id, date)),
    saveTypedReleaseDate: (id, date) =>
      writeAttempt("save typed release date", () => saveTypedReleaseDate(db, id, date)),
    unkeyedReleaseVideos: (after) =>
      attempt("read streamed songs to key for release dates", (db) =>
        selectUnkeyedReleaseVideos(db, after),
      ),
    keepReleaseVideos: (rows) =>
      writeAttempt("key streamed songs for release dates", () => keepReleaseVideos(db, rows)),
    dueStreamedSongs: (at) =>
      attempt(
        "read streamed songs due for a release date",
        (db) => selectDueStreamedSongs(db, at),
        (due) => due.songs.length,
      ),
    streamedReleaseKeys: (at) =>
      attempt("count streamed songs' release dates", (db) => countStreamedReleaseKeys(db, at)),
    withBesideGenres: (songs) =>
      attempt("read the genres beside songs' tags", (db) => withBesideGenres(db, songs)),
    streamedSongGenres: (videoIds) =>
      attempt("read streamed song genres", (db) => streamedSongGenres(db, videoIds)),
    streamGenreHints: (videoIds) =>
      attempt("read streamed song genre hints", (db) => streamGenreHints(db, videoIds)),
    streamGenres: (videoIds) =>
      attempt("read streamed songs' genres for Magic Queue", (db) => streamGenres(db, videoIds)),
    startGenres: (options) => Effect.promise(() => startPhoneGenres({ ...options, db })),
    classifyRadioGenres: (options) =>
      Effect.tryPromise({
        try: (signal) => classifyRadio({ ...options, signal }),
        catch: (cause) => new LibraryStoreError({ operation: "check radio genres", cause }),
      }),
    confirmedGenre: (options) =>
      Effect.tryPromise({
        try: () => confirmedTrackGenre({ ...options, db }),
        catch: (cause) => new LibraryStoreError({ operation: "decide a song's genre", cause }),
      }),
  };
};
