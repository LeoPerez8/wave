import { finishReplaySteps } from "@wave/client/db/offThreadReads";
import type { IndexedArtwork, IndexedTrack } from "@wave/client";
import { downloadRecoverySteps, selectDownloadsToForget } from "@wave/client/db/downloadRecovery";
import {
  selectListDownloadMembers,
  type DownloadListMembers,
} from "@wave/client/db/listDownloadMembers";
import type {
  ListDownloadsScope,
  YtDownloadJournalJob,
  MissingTrack,
  NoBetterCopy,
  QualityDirection,
  QualityFile,
  SongFile,
  ReplacedTrack,
  DuplicateCheckFile,
} from "@wave/core";
import * as Effect from "effect/Effect";
import type { CreditSplits } from "@wave/client/db/credits";
import {
  rememberNoBetterCopies,
  replaceTrackFile,
  selectNoBetterCopies,
  selectQualityFiles,
  selectReplacedTrack,
  type ReplacedFile,
} from "@wave/client/db/qualityReplacement";
import {
  forgetFileDeletions,
  pendingFileDeletions,
  recordFileDeletions,
} from "@wave/client/db/fileDeletions";
import {
  albumAllDownloaded,
  selectListDownloads,
  type DownloadedFile,
  type DownloadsOf,
} from "@wave/client/db/removeDownloads";
import {
  fixReplacementDuplicate,
  mergeDuplicateGroups,
  selectDuplicateCheckFiles,
  undoDuplicateMerges,
  type DuplicateFixToApply,
  type DuplicateGroupToMerge,
  type DuplicateGroupsMerged,
  type MovedHistory,
} from "@wave/client/db/replacementDuplicates";
import {
  selectDuplicateCopyDetails,
  markVideoAlbumNotFound,
  selectAlbumYears,
  selectSongFile,
} from "@wave/client/db/tracks";
import { selectAlbumsMissingSongs, selectMissingSongs } from "@wave/client/db/missingSongs";
import {
  LIBRARY_READ_REPLAY,
  type LibraryStoreAccess,
  type LibraryStoreError,
  now,
} from "./libraryStoreAccess.ts";
import type { PlayChanges } from "./playStore.ts";

/** The Library store's downloads and missing songs, better copies, files to delete and duplicates. */
export interface DownloadStore {
  readonly downloadsToForget: (
    jobs: readonly YtDownloadJournalJob[],
  ) => Effect.Effect<readonly string[], LibraryStoreError>;
  /** The plays, star and playlists of the Tracks [ids]: a duplicate's copies. */
  readonly duplicateCopyDetails: (
    ids: readonly number[],
  ) => Effect.Effect<ReturnType<typeof selectDuplicateCopyDetails>, LibraryStoreError>;
  /** Entries belonging to journal songs or saved files, without opening each list. */
  readonly listDownloadMembers: (
    scope: ListDownloadsScope,
  ) => Effect.Effect<DownloadListMembers, LibraryStoreError>;
  /**
   * The missing songs as downloading them takes them, in title order; with
   * [trackIds], only those still missing of them.
   */
  readonly missingSongs: (
    trackIds?: readonly number[],
  ) => Effect.Effect<readonly MissingTrack[], LibraryStoreError>;
  /** Each album of [albumIds]'s missing songs, as Track ids in album order. */
  readonly albumsMissingSongs: (
    albumIds: readonly number[],
  ) => Effect.Effect<readonly (readonly number[])[], LibraryStoreError>;
  /** Whether every song of an album is a file here and one was downloaded: its menu's Remove Downloads. */
  readonly albumAllDownloaded: (id: number) => Effect.Effect<boolean, LibraryStoreError>;
  /** A list's files, each with the reasons it could have to stay (Core's `downloadsRemoval`). */
  readonly listDownloads: (
    list: DownloadsOf,
  ) => Effect.Effect<readonly DownloadedFile[], LibraryStoreError>;
  /** Song [trackId]'s file with its bitrate and size; null when gone or without a file. */
  readonly songFile: (trackId: number) => Effect.Effect<SongFile | null, LibraryStoreError>;
  /** Every Library file with its length, bitrate and size (Core's `qualityDowngradeSongs` weighs them). */
  readonly qualityFiles: Effect.Effect<readonly QualityFile[], LibraryStoreError>;
  /** The Tracks recorded as having no better copy in [direction]. This phone only. */
  readonly noBetterCopies: (
    direction: QualityDirection,
  ) => Effect.Effect<readonly number[], LibraryStoreError>;
  /** Records songs as having no better copy (Core's `noBetterCopies`), each once. */
  readonly rememberNoBetterCopies: (
    songs: readonly NoBetterCopy[],
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Library song [trackId] as its replacement takes it; null when gone or without a file. */
  readonly replacedTrack: (
    trackId: number,
  ) => Effect.Effect<ReplacedTrack | null, LibraryStoreError>;
  /**
   * A replacement's new file takes over Track [trackId] in place, keeping its id, favorites,
   * plays, playlist entries and recording key; "gone" when the Track was removed meanwhile.
   */
  readonly replaceTrackFile: (
    trackId: number,
    track: IndexedTrack,
    artworkRows: readonly IndexedArtwork[],
  ) => Effect.Effect<ReplacedFile, LibraryStoreError>;
  /**
   * Records that the files [paths] must go (`schema.fileDeletions`); the app's
   * `finishFileDeletions` deletes them. The swap records its old file itself.
   */
  readonly recordFileDeletions: (
    paths: readonly string[],
  ) => Effect.Effect<void, LibraryStoreError>;
  /** The files still recorded for deletion, oldest first; a file a Track holds is dropped from them. */
  readonly pendingFileDeletions: Effect.Effect<readonly string[], LibraryStoreError>;
  /** Clears the records of the files [paths]: deleted, or missing. */
  readonly forgetFileDeletions: (
    paths: readonly string[],
  ) => Effect.Effect<void, LibraryStoreError>;
  /**
   * Notes that Deezer doesn't have the album of the music video downloaded as a song at [path]
   * (Core's `videoAlbumNotFound`): Fix Song asks no more.
   */
  readonly videoAlbumNotFound: (path: string) => Effect.Effect<void, LibraryStoreError>;
  /** The years of the other songs on the album of the song at [path] (`selectAlbumYears`). */
  readonly albumYears: (
    path: string,
  ) => Effect.Effect<readonly (number | null)[], LibraryStoreError>;
  /** The files the check for songs left twice pairs (Core's `replacementDuplicates`, `downloadDuplicates`). */
  readonly duplicateCheckFiles: Effect.Effect<readonly DuplicateCheckFile[], LibraryStoreError>;
  /**
   * Puts a song a replacement left twice back to one (`fixReplacementDuplicate`): the second
   * Track hands its history to the kept one and goes, the other file's deletion is recorded.
   * False when the Library changed meanwhile.
   */
  readonly fixReplacementDuplicate: (
    fix: DuplicateFixToApply,
  ) => Effect.Effect<boolean, LibraryStoreError>;
  /**
   * Library Health's Keep the Best, before the trash request (`mergeDuplicateGroups`): each
   * copy that goes hands its plays, star and playlist entries to the one that stays. A group
   * changed since the page read it is left out. Nothing leaves the Library.
   */
  readonly mergeDuplicateGroups: (
    groups: readonly DuplicateGroupToMerge[],
  ) => Effect.Effect<DuplicateGroupsMerged, LibraryStoreError>;
  /** Puts back what `mergeDuplicateGroups` moved, when Android kept the files. */
  readonly undoDuplicateMerges: (
    moved: readonly MovedHistory[],
  ) => Effect.Effect<void, LibraryStoreError>;
}

/** The downloads' part of the Library store, over its shared reads and writes. */
export const downloadStore = (
  { db, attempt, readBoundary, readHere, readSteppedOffThread, writeAttempt }: LibraryStoreAccess,
  {
    splits,
    countedPlaysChanged,
  }: {
    readonly splits: CreditSplits;
    readonly countedPlaysChanged: PlayChanges["countedPlaysChanged"];
  },
): DownloadStore => {
  return {
    downloadsToForget: (jobs) => {
      const operation = "read downloaded files";
      return readBoundary(
        operation,
        () => readHere(operation, (db) => selectDownloadsToForget(db, jobs)),
        async (replay, wait) => {
          const { value } = await finishReplaySteps(
            downloadRecoverySteps(jobs),
            now,
            LIBRARY_READ_REPLAY,
            wait,
          );
          return readSteppedOffThread(
            replay,
            operation,
            LIBRARY_READ_REPLAY,
            value.read,
            value.match,
            undefined,
            wait,
          );
        },
      );
    },

    duplicateCopyDetails: (ids) =>
      attempt("read duplicate copies", (db) => selectDuplicateCopyDetails(db, ids)),
    listDownloadMembers: (scope) =>
      attempt("read download list membership", (db) => selectListDownloadMembers(db, scope)),
    missingSongs: (trackIds) =>
      attempt("read missing songs", (db) => selectMissingSongs(db, trackIds)),
    albumsMissingSongs: (albumIds) =>
      attempt("read albums' missing songs", (db) => selectAlbumsMissingSongs(db, albumIds)),

    albumAllDownloaded: (id) =>
      attempt("read whether an album is downloaded", (db) => albumAllDownloaded(db, id)),
    listDownloads: (list) =>
      attempt("read a list's downloads", (db) => selectListDownloads(db, list)),

    songFile: (trackId) => attempt("read a song's file", (db) => selectSongFile(db, trackId)),
    qualityFiles: attempt("read the files' quality", (db) => selectQualityFiles(db)),
    noBetterCopies: (direction) =>
      attempt("read the songs with no better copy", (db) => selectNoBetterCopies(db, direction)),
    rememberNoBetterCopies: (songs) =>
      writeAttempt("remember the songs with no better copy", () =>
        rememberNoBetterCopies(db, songs),
      ),
    replacedTrack: (trackId) =>
      attempt("read a song to replace", (db) => selectReplacedTrack(db, trackId)),
    replaceTrackFile: (trackId, track, artworkRows) =>
      writeAttempt("replace a song's file", () =>
        replaceTrackFile(db, splits, trackId, track, artworkRows, Date.now()),
      ),
    recordFileDeletions: (paths) =>
      writeAttempt("record files to delete", () => recordFileDeletions(db, paths, Date.now())),
    pendingFileDeletions: attempt("read the files to delete", (db) => pendingFileDeletions(db)),
    forgetFileDeletions: (paths) =>
      writeAttempt("forget deleted files", () => forgetFileDeletions(db, paths)),
    albumYears: (path) => attempt("read an album's years", (db) => selectAlbumYears(db, path)),
    videoAlbumNotFound: (path) =>
      writeAttempt("note a music video's album isn't on Deezer", () =>
        markVideoAlbumNotFound(db, path),
      ),
    duplicateCheckFiles: attempt("read the files a replacement may have left twice", (db) =>
      selectDuplicateCheckFiles(db),
    ),
    fixReplacementDuplicate: (fix) =>
      writeAttempt("put a song left twice back to one", () =>
        fixReplacementDuplicate(db, splits, fix, Date.now()),
      ).pipe(Effect.tap((fixed) => Effect.sync(() => fixed && countedPlaysChanged()))),
    mergeDuplicateGroups: (groups) =>
      writeAttempt("merge duplicate copies", () =>
        mergeDuplicateGroups(db, groups, Date.now()),
      ).pipe(
        Effect.tap((done) => Effect.sync(() => done.moved.length > 0 && countedPlaysChanged())),
      ),
    undoDuplicateMerges: (moved) =>
      writeAttempt("undo the merge of duplicate copies", () =>
        undoDuplicateMerges(db, moved, Date.now()),
      ).pipe(Effect.tap(() => Effect.sync(() => moved.length > 0 && countedPlaysChanged()))),
  };
};
