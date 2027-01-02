import { beatSource, keepBeatEdge, type BeatSource } from "@wave/client/db/beatEdges";
import {
  pendingDjMoodSongs,
  keepDjMoodFeatures,
  djCatalogMoodFeatureRows,
  djMoodFeatureRows,
  type DjMoodFeatureWrite,
  type DjMoodLookupPage,
} from "@wave/client/db/djMoodFeatures";
import {
  rememberSoundStreams,
  pendingDjLibraryMoodSongs,
  missingMenuSound,
  menuSoundGaps,
  transitionFeatureSteps,
  keepDjLibraryMoodFeatures,
  djLibraryMoodFeatureRows,
  type DjLibraryMoodFeatureWrite,
  type DjLibraryMoodSong,
} from "@wave/client/db/djLibraryMoodFeatures";
import {
  djMoodFeaturesSteps,
  type SongLoudness,
  type AlbumLoudness,
  type CatalogPage,
} from "@wave/core";
import {
  saveMeasurement,
  saveMeasurements,
  selectLibraryGains,
  selectLibraryToMeasure,
  selectSongLoudness,
  selectAlbumLoudness,
  selectSongsToMeasure,
  type MeasuredSong,
  type SongMeasurement,
  type SongToMeasure,
} from "@wave/client/db/loudness";
import * as Effect from "effect/Effect";
import {
  LIBRARY_READ_REPLAY,
  type LibraryStoreAccess,
  type LibraryStoreError,
} from "./libraryStoreAccess.ts";

/** How the Library store's songs sound: loudness, Smart Crossfade windows and mood features. */
export interface SoundStore {
  /**
   * What's known of the loudness of the songs [ids] (Normalize Volume), by
   * Track id: those with a file and a value; the others are left out.
   */
  /** Every Library song of a local album, for Normalize Volume completeness and priority. */
  readonly albumLoudness: (id: number) => Effect.Effect<AlbumLoudness | null, LibraryStoreError>;
  readonly songLoudness: (
    ids: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, SongLoudness>, LibraryStoreError>;
  readonly beatSource: (
    path: string,
    tail: boolean,
    method: number,
  ) => Effect.Effect<BeatSource | undefined, LibraryStoreError>;
  readonly keepBeatEdge: (
    source: BeatSource,
    result: string,
  ) => Effect.Effect<void, LibraryStoreError>;
  /**
   * The songs among [ids], in their order, Normalize Volume should measure:
   * Library files without tags not measured, or tried, as they are now.
   */
  readonly songsToMeasure: (
    ids: readonly number[],
  ) => Effect.Effect<readonly SongToMeasure[], LibraryStoreError>;
  /**
   * Keeps what measuring [song] gave (null: it couldn't be measured); false
   * when its file changed meanwhile or it has tags now, and nothing was kept.
   */
  readonly saveMeasurement: (
    song: SongToMeasure,
    measurement: SongMeasurement,
  ) => Effect.Effect<boolean, LibraryStoreError>;
  /** The gain every Library song with a value plays at, for the typical gain (Core's `typicalGain`). */
  readonly libraryGains: Effect.Effect<readonly number[], LibraryStoreError>;
  /**
   * Every Library file needing loudness or beat analysis, oldest first, for the charging job.
   * [failed] is how native keeps an end it can't measure; [normalize], whether loudness is measured;
   * [m4aMethod], the version M4A ends are measured under.
   */
  readonly libraryToMeasure: (
    method: number,
    failed: string | undefined,
    normalize: boolean,
    m4aMethod: number | undefined,
  ) => Effect.Effect<readonly SongToMeasure[], LibraryStoreError>;
  /**
   * Keeps what the charging job measured, in one go; the Track ids kept,
   * leaving out files that changed since or have tags now.
   */
  readonly saveMeasurements: (
    measured: readonly MeasuredSong[],
  ) => Effect.Effect<readonly number[], LibraryStoreError>;
  /** Candidate catalog songs due for local mood feature lookup. */
  readonly pendingDjMoodSongs: (
    after: string,
    now: number,
    requested?: readonly string[],
  ) => Effect.Effect<DjMoodLookupPage, LibraryStoreError>;
  /** Keeps feature matches permanently and misses for their retry window. */
  readonly keepDjMoodFeatures: (
    writes: readonly DjMoodFeatureWrite[],
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Cached ReccoBeats features by YouTube video id. */
  readonly djMoodFeatures: (
    videoIds: readonly string[],
  ) => Effect.Effect<ReadonlyMap<string, import("@wave/core").DjAudioFeatures>, LibraryStoreError>;
  /** Cached ReccoBeats features of every candidate catalog song, by YouTube video id (#1584). */
  readonly djCatalogMoodFeatures: () => Effect.Effect<
    ReadonlyMap<string, import("@wave/core").DjAudioFeatures>,
    LibraryStoreError
  >;
  /** Trusted Library recordings due for an idle lookup, prioritizing current demand. */
  readonly menuSoundGaps: (
    ids: readonly number[],
    videos: readonly string[],
  ) => Effect.Effect<ReturnType<typeof menuSoundGaps>, LibraryStoreError>;
  readonly missingMenuSound: (
    ids: readonly number[],
    videos: readonly string[],
    playlists: readonly number[],
  ) => Effect.Effect<boolean, LibraryStoreError>;
  readonly rememberSoundStreams: (
    songs: CatalogPage["songs"],
  ) => Effect.Effect<void, LibraryStoreError>;
  readonly pendingDjLibraryMoodSongs: (
    afterTrackId: number,
    now: number,
    demand?: { readonly paths: readonly string[]; readonly videos: readonly string[] },
  ) => Effect.Effect<readonly DjLibraryMoodSong[], LibraryStoreError>;
  /** Keeps Library songs' feature matches for their ISRC, and misses for their retry window. */
  readonly keepDjLibraryMoodFeatures: (
    writes: readonly DjLibraryMoodFeatureWrite[],
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Library songs' cached ReccoBeats features, by Track id as Core's candidates name it. */
  readonly streamTransitionProfiles: () => Effect.Effect<
    ReadonlyMap<string, import("@wave/core").TransitionSound>,
    LibraryStoreError
  >;
  readonly transitionProfiles: () => Effect.Effect<
    ReadonlyMap<string, import("@wave/core").TransitionSound>,
    LibraryStoreError
  >;
  readonly djLibraryMoodFeatures: () => Effect.Effect<
    ReadonlyMap<string, import("@wave/core").DjAudioFeatures>,
    LibraryStoreError
  >;
}

/** The songs' sound part of the Library store, over its shared reads and writes. */
export const soundStore = ({
  db,
  attempt,
  attemptStepped,
  writeAttempt,
}: LibraryStoreAccess): SoundStore => {
  return {
    albumLoudness: (id) => attempt("read the album loudness", (db) => selectAlbumLoudness(db, id)),
    songLoudness: (ids) => attempt("read the songs' loudness", (db) => selectSongLoudness(db, ids)),
    songsToMeasure: (ids) =>
      attempt("read the songs to measure", (db) => selectSongsToMeasure(db, ids)),
    beatSource: (path, tail, method) =>
      attempt("read a Smart Crossfade window", (db) => beatSource(db, path, tail, method)),
    keepBeatEdge: (source, result) =>
      writeAttempt("save a Smart Crossfade window", () => keepBeatEdge(db, source, result)),
    saveMeasurement: (song, measurement) =>
      writeAttempt("save a song's measurement", () => saveMeasurement(db, song, measurement)),
    libraryGains: attempt("read the Library's gains", (db) => selectLibraryGains(db)),
    libraryToMeasure: (method, failed, normalize, m4aMethod) =>
      attempt("read the Library's songs to measure", (db) =>
        selectLibraryToMeasure(db, method, failed, normalize, m4aMethod),
      ),
    saveMeasurements: (measured) =>
      writeAttempt("save the songs' measurements", () => saveMeasurements(db, measured)),

    pendingDjMoodSongs: (after, now, requested) =>
      attempt(
        "read pending DJ mood songs",
        (db) => pendingDjMoodSongs(db, after, now, undefined, requested),
        // The page's songs, not the page: an empty one logged as "1 row" looked like a stuck song.
        (page) => page.songs.length + page.unreadable.length,
      ),
    keepDjMoodFeatures: (writes) =>
      writeAttempt("save DJ mood features", () => keepDjMoodFeatures(db, writes)),
    // One statement, its rows read as features in slices: thousands of candidates held JS
    // for seconds in a statement per 500 ids, each one a replay pass (#1532).
    djMoodFeatures: (videoIds) =>
      attemptStepped(
        "read DJ mood features",
        LIBRARY_READ_REPLAY,
        (db) => djMoodFeatureRows(db, videoIds),
        djMoodFeaturesSteps,
      ),
    // Joined in SQLite: the catalog's thousands of video ids aren't passed in (#1584).
    djCatalogMoodFeatures: () =>
      attemptStepped(
        "read DJ catalog mood features",
        LIBRARY_READ_REPLAY,
        djCatalogMoodFeatureRows,
        djMoodFeaturesSteps,
      ),
    menuSoundGaps: (ids, videos) =>
      attempt("read playlist menu sound", (db) => menuSoundGaps(db, ids, videos)),
    missingMenuSound: (ids, videos, playlists) =>
      attempt("read missing menu sound", (db) => missingMenuSound(db, ids, videos, playlists)),
    rememberSoundStreams: (songs) =>
      writeAttempt("remember verified streams", () => rememberSoundStreams(db, songs)),
    pendingDjLibraryMoodSongs: (afterTrackId, now, demand) =>
      attempt("read pending DJ Library mood songs", (db) =>
        pendingDjLibraryMoodSongs(db, afterTrackId, now, undefined, demand),
      ),
    keepDjLibraryMoodFeatures: (writes) =>
      writeAttempt("save DJ Library mood features", () => keepDjLibraryMoodFeatures(db, writes)),
    streamTransitionProfiles: () =>
      attemptStepped(
        "read Magic Queue stream profiles",
        LIBRARY_READ_REPLAY,
        djCatalogMoodFeatureRows,
        transitionFeatureSteps,
      ),
    transitionProfiles: () =>
      attemptStepped(
        "read Magic Queue sound profiles",
        LIBRARY_READ_REPLAY,
        (db) => djLibraryMoodFeatureRows(db, true),
        transitionFeatureSteps,
      ),
    djLibraryMoodFeatures: () =>
      attemptStepped(
        "read DJ Library mood features",
        LIBRARY_READ_REPLAY,
        djLibraryMoodFeatureRows,
        djMoodFeaturesSteps,
      ),
  };
};
