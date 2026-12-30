import {
  removeRootSync,
  ensureDefaultRoot,
  downloadRoots,
  listRoots,
  addRoot,
  addExcludedFolder,
  excludedFolders,
  indexedFiles,
  markScanned,
  removeExcludedFolder,
} from "@wave/client/db/libraryQueries";
import type {
  IndexedArtwork,
  IndexedKnownFile,
  IndexedTrack,
  PathMove,
  ScanRoot,
  ScanRootSummary,
} from "@wave/client";
import type { LeavingSong, IndexedFile } from "@wave/core";
import { publishSavedRecordings } from "./libraryChanges";
import { selectLeavingSong, selectLeavingSongs } from "@wave/client/db/leavingSong";
import * as Effect from "effect/Effect";
import {
  creditRuleChanged,
  type CreditSplits,
  readLibraryCredits,
  warmCreditSplitsSteps,
} from "@wave/client/db/credits";
import {
  hasUnscannedRoot,
  pruneLeftBy,
  saveBatch,
  selectFiledUnder,
  type SavedBatch,
} from "@wave/client/db/save";
import { selectKnownFiles } from "@wave/client/db/tracks";
import {
  filesGone,
  orderVanishedFiles,
  leaveFiles,
  removeSongs,
} from "@wave/client/db/missingSongs";
import {
  selectSkippedFiles,
  skipFiles,
  unskipFiles,
  type SkippedFile,
} from "@wave/client/db/skippedFiles";
import {
  LIBRARY_READ_REPLAY,
  type LibraryStoreAccess,
  type LibraryStoreError,
} from "./libraryStoreAccess.ts";

/** The Library store's music folders, what a scan saves and cleans up, and songs leaving the Library. */
export interface ScanStore {
  /** Adds [path] as a scan root when there are no roots yet; returns the roots. */
  readonly ensureDefaultRoot: (
    path: string,
  ) => Effect.Effect<readonly ScanRoot[], LibraryStoreError>;
  /** Current download destinations without scanning the track table. */
  readonly downloadRoots: Effect.Effect<readonly ScanRoot[], LibraryStoreError>;
  /** Every scan root in the order it was added, with its track count. */
  readonly listRoots: Effect.Effect<readonly ScanRootSummary[], LibraryStoreError>;
  /**
   * Adds [path] as a root the owner picked and removes the roots in [drop]
   * (see Core's `planAddRoot`). No root is a default one afterwards.
   */
  readonly addRoot: (
    path: string,
    drop: readonly string[],
  ) => Effect.Effect<void, LibraryStoreError>;
  /**
   * Removes a root and the tracks no other root covers (signed in to a Wave
   * account, they stay as missing songs: `leaveFiles`), then the albums,
   * artists, genres and folders left without tracks. The last root can't be removed.
   */
  readonly removeRoot: (path: string) => Effect.Effect<void, LibraryStoreError>;
  readonly excludedFolders: Effect.Effect<readonly string[], LibraryStoreError>;
  /**
   * Upserts one scanner batch (and the artwork it references) in a single
   * transaction. [moves] first re-point indexed tracks to the paths they were
   * found under, so they keep their id (and with it history and favorites).
   * Playlists' YT Music entries the saved tracks are become them, unless
   * [linkEntries] is false (a scan's batches: `linkPlaylistEntries` once it ends).
   * The saved tracks that are favorites without a file get their star
   * (`SavedBatch.starred`; `showSavedStars` shows them).
   */
  readonly saveBatch: (
    tracks: readonly IndexedTrack[],
    artwork: readonly IndexedArtwork[],
    moves?: readonly PathMove[],
    options?: { readonly linkEntries?: boolean },
  ) => Effect.Effect<SavedBatch, LibraryStoreError>;
  /**
   * Saves the index entries of files whose tags Wave just wrote (a download's
   * fill-in), as `saveBatch` without linking playlist entries (titles, artists
   * and lengths are as they were), then drops the album, genre and artists the
   * new tags left without songs, by index rather than over the whole Library
   * (#1661).
   */
  readonly saveTagEdit: (
    tracks: readonly IndexedTrack[],
    artwork: readonly IndexedArtwork[],
  ) => Effect.Effect<SavedBatch, LibraryStoreError>;
  /**
   * Reads the Library's credits off the JS thread and builds their splitter in steps, so
   * a scan's first save doesn't (#1436); nothing once a save has.
   */
  readonly warmCreditSplits: Effect.Effect<void, LibraryStoreError>;
  /** Whether one of [roots] has never finished a scan (Core's `scanEnd` `firstScan`). */
  readonly hasUnscannedRoot: (
    roots: readonly string[],
  ) => Effect.Effect<boolean, LibraryStoreError>;
  readonly markScanned: (
    roots: readonly string[],
    at: number,
  ) => Effect.Effect<void, LibraryStoreError>;

  /** The indexed files under [roots], for an incremental scan to skip the unchanged ones. */
  readonly knownFiles: (
    roots: readonly string[],
  ) => Effect.Effect<readonly IndexedKnownFile[], LibraryStoreError>;
  /** The voice notes and recordings under [roots] that scans left out, for the next one to pass over. */
  readonly skippedFiles: (
    roots: readonly string[],
  ) => Effect.Effect<readonly SkippedFile[], LibraryStoreError>;
  /**
   * Leaves [files] (voice notes and recordings) out of the Library: a song
   * indexed at one of them goes as Remove from Library takes it, never as a
   * missing song. Resolves to how many songs left.
   */
  readonly skipFiles: (files: readonly SkippedFile[]) => Effect.Effect<number, LibraryStoreError>;
  /** Forgets the skipped files at [paths]: gone, or music after all. */
  readonly unskipFiles: (paths: readonly string[]) => Effect.Effect<void, LibraryStoreError>;
  /** Order a long scan cleanup so deleting duplicate recordings preserves the first star. */
  readonly orderVanishedFiles: (
    paths: readonly string[],
  ) => Effect.Effect<readonly string[], LibraryStoreError>;
  /** What identifies the indexed files at [paths] when they turn up elsewhere. */
  readonly indexedFiles: (
    paths: readonly string[],
  ) => Effect.Effect<readonly IndexedFile[], LibraryStoreError>;
  /**
   * The files at [paths] are gone (a scan no longer found them): signed in
   * to a Wave account their songs stay as missing songs, signed out they
   * leave the Library. Then the albums, artists, genres and folders left
   * without tracks go (also after tag changes, so call it once per scan).
   * With no files, it does nothing when nothing was written since it last ran.
   * Answers whether it filed the whole Library by a new rule for splitting credits.
   */
  readonly filesGone: (
    paths: readonly string[],
    more?: boolean,
  ) => Effect.Effect<boolean, LibraryStoreError>;
  /**
   * Takes these songs out of the Library and, signed in, out of the Wave
   * account (Remove from Library; Delete once their files are gone).
   * Their playlist entries stay, as songs without a file.
   */
  readonly removeSongs: (trackIds: readonly number[]) => Effect.Effect<void, LibraryStoreError>;
  /** Excludes [path] and drops the exclusions in [drop] (see Core's `planExclusion`). */
  readonly addExcludedFolder: (
    path: string,
    drop: readonly string[],
  ) => Effect.Effect<void, LibraryStoreError>;
  readonly removeExcludedFolder: (path: string) => Effect.Effect<void, LibraryStoreError>;
  /**
   * The Library song [id] as it would leave the Library (Core's
   * `LeavingSong`: its video id, its credits split); null when it isn't there.
   */
  readonly leavingSong: (id: number) => Effect.Effect<LeavingSong | null, LibraryStoreError>;
  /** Each of the songs [ids] as it leaves the Library (`leavingSong`), by song id. */
  readonly leavingSongs: (
    ids: readonly number[],
  ) => Effect.Effect<ReadonlyMap<number, LeavingSong>, LibraryStoreError>;
}

/** The scan's part of the Library store, over its shared reads and writes. */
export const scanStore = (
  { db, attempt, attemptStepped, writeAttempt, writes }: LibraryStoreAccess,
  splits: CreditSplits,
): ScanStore => {
  // Null until this process cleans up: a save before it started may have left something.
  let prunedAt: string | null = null;

  return {
    ensureDefaultRoot: (path) =>
      writeAttempt("set up scan roots", () => ensureDefaultRoot(db, path)),

    downloadRoots: attempt("read download folders", (db) => downloadRoots(db)),
    listRoots: attempt("list music folders", (db) => listRoots(db)),

    addRoot: (path, drop) => writeAttempt("add a music folder", () => addRoot(db, path, drop)),

    removeRoot: (path) =>
      writeAttempt("remove a music folder", () => removeRootSync(db, splits, path)),

    excludedFolders: attempt("read excluded folders", (db) => excludedFolders(db)),

    saveBatch: (tracks, artworkRows, moves = [], options) =>
      writeAttempt("save scanned tracks", () =>
        saveBatch(db, splits, tracks, artworkRows, moves, Date.now(), options),
      ).pipe(Effect.tap(() => Effect.sync(() => publishSavedRecordings(tracks)))),

    saveTagEdit: (tracks, artworkRows) =>
      writeAttempt("save written tags", () => {
        const paths = tracks.map((track) => track.path);
        const before = selectFiledUnder(db, paths);
        const saved = saveBatch(db, splits, tracks, artworkRows, [], Date.now(), {
          linkEntries: false,
        });
        db.transaction((tx) => pruneLeftBy(tx, splits, paths, before));
        return saved;
      }).pipe(Effect.tap(() => Effect.sync(() => publishSavedRecordings(tracks)))),

    warmCreditSplits: Effect.suspend(() =>
      splits.known !== null
        ? Effect.void
        : attemptStepped(
            "read the Library's credits",
            LIBRARY_READ_REPLAY,
            (db) => readLibraryCredits(db),
            (credits) => warmCreditSplitsSteps(splits, credits),
          ),
    ),

    hasUnscannedRoot: (roots) =>
      attempt("read which folders were scanned", (db) => hasUnscannedRoot(db, roots)),

    markScanned: (roots, at) =>
      writeAttempt("record the scan", () => {
        if (roots.length === 0) return;
        const pruned = prunedAt !== null && prunedAt === writes();
        markScanned(db, roots, at);
        // When a scan ends: nothing the cleanup reads, so the Library stays cleaned up.
        if (pruned) prunedAt = writes();
      }),

    knownFiles: (roots) => attempt("read the library index", (db) => selectKnownFiles(db, roots)),
    skippedFiles: (roots) =>
      attempt("read skipped voice notes", (db) => selectSkippedFiles(db, roots)),
    skipFiles: (files) =>
      writeAttempt("skip voice notes", () => skipFiles(db, splits, files, Date.now())),
    unskipFiles: (paths) =>
      writeAttempt("forget skipped voice notes", () => unskipFiles(db, paths)),

    indexedFiles: (paths) => attempt("read missing files", (db) => indexedFiles(db, paths)),

    orderVanishedFiles: (paths) =>
      attempt("order missing files", (reader) => orderVanishedFiles(reader, paths)),
    filesGone: (paths, more = false) =>
      writeAttempt("update songs whose files are gone", () => {
        if (paths.length === 0 && prunedAt === writes()) return false;
        // Prune once, after the last group. An interrupted scan leaves cleanup
        // due even when the next scan finds no further missing paths.
        if (more) {
          db.transaction((tx) => leaveFiles(tx, paths, Date.now()));
          prunedAt = null;
          return false;
        }
        const refiled = creditRuleChanged(db);
        filesGone(db, splits, paths, Date.now());
        prunedAt = writes();
        return refiled;
      }),

    removeSongs: (trackIds) =>
      writeAttempt("remove songs from the library", () =>
        removeSongs(db, splits, trackIds, Date.now()),
      ),

    addExcludedFolder: (path, drop) =>
      writeAttempt("exclude a folder", () => addExcludedFolder(db, path, drop)),

    removeExcludedFolder: (path) =>
      writeAttempt("include a folder again", () => {
        removeExcludedFolder(db, path);
      }),

    leavingSong: (id) => attempt("read the song leaving", (db) => selectLeavingSong(db, id)),
    leavingSongs: (ids) => attempt("read the songs leaving", (db) => selectLeavingSongs(db, ids)),
  };
};
