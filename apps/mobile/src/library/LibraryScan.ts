import { registerTimingBackground, timingBackgroundChanged } from "@/lib/timing";
import {
  createLandings,
  explicitFromAdvisory,
  isrcFromTag,
  gainTags,
  isVoiceNoteOrRecording,
  normalizeTrack,
  planAddRoot,
  planExclusion,
  scanEnd,
  scanAnnounceDue,
  scanTimingsLogLine,
  scanWaitsLogLine,
  type IndexedFile,
  type LibraryChange,
} from "@wave/core";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { refreshDownloadPolicy } from "./downloadPolicy";
import { finishFileDeletions } from "./fileDeletions";
import * as Stream from "effect/Stream";

import { namedWork, runSteps } from "@/lib/stepped";
import {
  readScanIndex,
  meterScan,
  saveScanBatch,
  scanSaveSlice,
  finishScanIndex,
  forgetSkippedFiles,
  skipVoiceNoteFiles,
} from "./startupJobs";

import { inSlice, scanTurnEffect, startupTurnEffect } from "@/lib/backgroundWork";
import { appLog } from "@/log/appLog";
import { makeExternalStore } from "@wave/client/externalStore";
import { argbToHex, type NativeArtwork, type NativeScannedTrack } from "@/native/waveNative";
import { skipVoiceNotes } from "@/settings/skipVoiceNotes";
import { RUNNING_VERSION } from "@/updates/runningVersion";

import type { ArtworkPalette } from "@wave/client/db/schema";
import type { SkippedFile } from "@wave/client/db/skippedFiles";
import { publishLibraryChange, publishSavedStars, publishScanFinished } from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";
import { type IndexedArtwork, type IndexedTrack } from "@wave/client";
import { NativeScanner, type ScanEvent } from "./NativeScanner";
import { scanAddedChanges, scanBatchChange } from "./scanChanges";

export type ScanState =
  | { readonly status: "idle" }
  | {
      readonly status: "scanning";
      /**
       * `full` when nothing under the scanned roots was indexed yet (the first
       * scan, a new folder); `incremental` when only changes need reading.
       */
      readonly kind: "full" | "incremental";
      readonly phase: "discovering" | "reading";
      readonly filesFound: number;
      /** Files whose tags were read so far. */
      readonly filesRead: number;
      /** Found files already indexed as they are, which aren't read again. */
      readonly filesUnchanged: number;
    }
  | { readonly status: "done"; readonly filesFound: number }
  | { readonly status: "failed"; readonly message: string };

/** Progress of the current or last scan, for the Library banner. */
export const scanState = makeExternalStore<ScanState>({ status: "idle" });
registerTimingBackground("scan", () => (scanState.get().status === "scanning" ? "scan" : null));
scanState.subscribe(timingBackgroundChanged);

/** Bumped after every batch is committed, so lists know to re-query. */
export const libraryVersion = makeExternalStore(0);

let editsVersion = 0;
/**
 * Moves with `libraryVersion` on every change but a download landing (a
 * deletion, an edit, a scan): downloads' clean-up runs on those mid-run.
 */
export const libraryEditsVersion = (): number => editsVersion;

/**
 * Bumps `libraryVersion` and announces [changes] to shared queries; [landing]: downloads landed.
 * What follows the Library hears it synchronously, in one slice named for the block log.
 */
const changeLibrary = (changes: readonly LibraryChange[], landing: boolean): void =>
  inSlice("Library change", () => {
    if (!landing) editsVersion++;
    libraryVersion.update((version) => version + 1);
    for (const change of changes) publishLibraryChange(change);
  });

const bumpLibraryVersion = (...changes: readonly LibraryChange[]): void =>
  changeLibrary(changes, false);

const FOLDERS: LibraryChange = { kind: "folders" };
/** A scan's link turned playlists' streamed entries into Library songs. */
const ENTRIES_LINKED: LibraryChange = { kind: "playlists" };
/** A download's link turned playlists' streamed entries into its songs (`linkDownloadedEntries`). */
const DOWNLOAD_ENTRIES_LINKED: LibraryChange = { kind: "playlists", burst: true };

/** A genre classification changed what streamed songs' genres or hints read: the mixes read them again. */
export const streamedGenresEdited = (): void => bumpLibraryVersion({ kind: "streamed" });

/** A download's link turned playlists' streamed entries into its songs (`linkDownloadedEntries`). */
export const downloadEntriesLinked = (): void => changeLibrary([DOWNLOAD_ENTRIES_LINKED], true);

/**
 * The owner changed the library outside a scan (deleted songs, edited tags,
 * the Wave account sent changes): lists over tracks re-read straight away.
 * [trackIds]: the tracks changed, when known. A download landing is
 * `songsLanded`.
 */
export const libraryEdited = (trackIds?: readonly number[]): void => {
  bumpLibraryVersion(
    trackIds === undefined ? { kind: "tracks" } : { kind: "tracks", ids: trackIds },
  );
};

const landings = createLandings({
  schedule: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
  announce: (change) => changeLibrary([change], true),
});

/**
 * Downloads landed Tracks [trackIds] in the Library (an import, a quality
 * replacement): lists hear of them together, as a burst naming them, at most
 * every 2 s, and at once for the run's [last] song or when the run ends (no
 * ids). [fillIn]: they wait for their fill-in (`songsFilledIn`), 2 s at most,
 * so a song and its fill-in are one change (Core's `createLandings`).
 */
export const songsLanded = (
  trackIds: readonly number[],
  options?: { readonly last?: boolean; readonly fillIn?: boolean },
): void => {
  landings.land(trackIds, options);
  if (trackIds.length > 0) filesAdded();
};

/** Who hears that new files came into the Library (the duplicate check). */
const filesAddedListeners = new Set<() => void>();

const filesAdded = (): void => {
  for (const listener of filesAddedListeners) listener();
};

/**
 * Calls [listener] whenever new files come into the Library: a download lands Tracks, or a scan
 * saves files. Returns how to stop.
 */
export const onFilesAdded = (listener: () => void): (() => void) => {
  filesAddedListeners.add(listener);
  return () => filesAddedListeners.delete(listener);
};

/** The fill-in of downloaded Tracks [trackIds] is done; [wrote]: it changed them (Core's `Landings.filled`). */
export const songsFilledIn = (trackIds: readonly number[], options: { readonly wrote: boolean }) =>
  landings.filled(trackIds, options);

/** A track as the scanner read it, as the index stores it. */
export const toIndexedTrack = (native: NativeScannedTrack): IndexedTrack => ({
  ...normalizeTrack(native),
  sizeBytes: native.sizeBytes,
  modifiedAt: native.modifiedAt,
  sampleRate: native.sampleRate,
  bitrateKbps: native.bitrateKbps,
  artworkHash: native.artworkHash,
  hasLyrics: native.hasLyrics,
  explicit: explicitFromAdvisory(native.advisory),
  loudness: gainTags(native.loudnessTags ?? {}),
  isrc: isrcFromTag(native.isrc),
});

export const toIndexedArtwork = (native: NativeArtwork): IndexedArtwork => {
  const palette: Record<string, string> = {};
  for (const [name, argb] of Object.entries(native.palette)) {
    if (typeof argb === "number") palette[name] = argbToHex(argb);
  }
  return {
    hash: native.hash,
    path: native.path,
    thumbPath: native.thumbPath,
    palette: palette as ArtworkPalette,
  };
};

/** Shows a failed scan in the banner instead of failing the fiber; an interruption just resets it. */
const reportFailures = <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A | void, never, R> =>
  self.pipe(
    Effect.catchCause((cause) =>
      Effect.sync(() => {
        if (Cause.hasInterruptsOnly(cause)) {
          scanState.set({ status: "idle" });
          return;
        }
        const error = Cause.squash(cause);
        scanState.set({
          status: "failed",
          message: error instanceof Error ? error.message : String(error),
        });
      }),
    ),
  );

/**
 * Scans [roots] against the index: only new and changed files are read, moved
 * and renamed files keep their rows (Core's `reconcileScan`), and indexed files
 * the scan no longer finds are removed once it completes. With Skip voice notes
 * and recordings on, voice notes and recordings (Core's `isVoiceNoteOrRecording`)
 * stay out: indexed ones leave first, new ones are never saved, and either kind
 * is passed over unread by later scans while unchanged.
 */
const scanFolders = (roots: readonly string[]) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const scanner = yield* NativeScanner;
    // Without access the folders look empty, and every song would be removed as missing.
    if (!(yield* scanner.hasAllFilesAccess)) return;
    // Files recorded for deletion (a replaced song's old file) go first, at launch included;
    // one that couldn't be deleted is left out, so it never comes back as a second song.
    const undeleted = yield* finishFileDeletions("scan", { between: startupTurnEffect });
    const undeletedRecordedFiles =
      undeleted.length === 0
        ? new Set<string>()
        : yield* runSteps(
            (function* () {
              const files = new Set<string>();
              for (const path of undeleted) {
                files.add(path);
                yield;
              }
              return files;
            })(),
            startupTurnEffect,
          );
    yield* startupTurnEffect;
    const excluded = yield* store.excludedFolders;
    const skipping = skipVoiceNotes();
    const { known, indexed, skipped, scanKnown, left } = yield* readScanIndex(
      store,
      roots,
      startupTurnEffect,
      skipping,
    );
    // Voice notes indexed before (or before the switch went on) left the Library.
    if (left > 0) bumpLibraryVersion({ kind: "tracks" });
    const kind = known.length === 0 ? "full" : "incremental";
    // Music folders shows a folder no scan finished yet without its song count.
    yield* startupTurnEffect;
    const firstScan = yield* store.hasUnscannedRoot(roots);
    // The first save would otherwise read and build the credit splitter in one hold.
    yield* startupTurnEffect;
    yield* store.warmCreditSplits;

    // Indexed files the scan didn't find that no batch has matched yet.
    let missing: readonly IndexedFile[] = [];
    /** Skipped files the scan didn't find, forgotten once it completes. */
    let skippedGone: readonly string[] = [];
    /** Files this scan saved (new, changed, moved). */
    let saved = 0;
    const savedTrackIds: number[] = [];
    const startedAt = Date.now();
    // Where the scan's time goes, for its log line (#1436).
    const timings = {
      read: 0,
      batches: 0,
      savingMs: 0,
      longestSaveMs: 0,
      announcingMs: 0,
      longestAnnounceMs: 0,
    };
    const scanStart = performance.now();
    const meter = meterScan();
    // Batches share quiet windows; the cleanup's longer transactions each wait for their own.
    const scanTurn = meter.counted(scanTurnEffect);
    const turn = meter.counted(startupTurnEffect);
    // Saved songs not yet told to the app, and when it last was: batches are told together at
    // Core's pace (`scanAnnounceDue`), and the scan's end names every song it saved.
    let unannounced: number[] = [];
    let announcedAt: number | undefined;
    const announceSaved = () => {
      announcedAt = Date.now();
      if (unannounced.length === 0) return;
      const announcing = performance.now();
      bumpLibraryVersion(scanBatchChange(unannounced));
      unannounced = [];
      const ms = performance.now() - announcing;
      timings.announcingMs += ms;
      timings.longestAnnounceMs = Math.max(timings.longestAnnounceMs, ms);
    };
    scanState.set({
      status: "scanning",
      kind,
      phase: "discovering",
      filesFound: 0,
      filesRead: 0,
      filesUnchanged: 0,
    });

    const handleEvent = (event: ScanEvent) =>
      Effect.gen(function* () {
        switch (event._tag) {
          case "Progress":
            scanState.set({
              status: "scanning",
              kind,
              phase: event.phase,
              filesFound: event.filesFound,
              filesRead: event.filesRead,
              filesUnchanged: event.filesUnchanged,
            });
            return;
          case "Missing":
            yield* scanTurn;
            missing = yield* store.indexedFiles(event.paths);
            if (skipped.size > 0) {
              skippedGone = yield* runSteps(
                (function* () {
                  const paths: string[] = [];
                  for (const path of event.paths) {
                    if (skipped.has(path)) paths.push(path);
                    yield;
                  }
                  return paths;
                })(),
                scanTurn,
              );
            }
            return;
          case "Batch": {
            const { read, voiceNotes, music } = yield* runSteps(
              (function* () {
                const tracks: IndexedTrack[] = [];
                // Files left out as voice notes, and skipped files that turned out music.
                const notes: SkippedFile[] = [];
                const turnedMusic: string[] = [];
                for (const native of event.tracks) {
                  if (!undeletedRecordedFiles.has(native.path)) {
                    const track = toIndexedTrack(native);
                    if (skipping && isVoiceNoteOrRecording(track, roots)) {
                      notes.push({
                        path: track.path,
                        sizeBytes: track.sizeBytes,
                        modifiedAt: track.modifiedAt,
                      });
                    } else {
                      tracks.push(track);
                      if (skipped.has(track.path)) turnedMusic.push(track.path);
                    }
                  }
                  yield;
                }
                return { read: tracks, voiceNotes: notes, music: turnedMusic };
              })(),
              scanTurn,
            );
            if (voiceNotes.length > 0) {
              // An indexed file that changed into a voice note leaves with its song.
              const gone = yield* skipVoiceNoteFiles(store, voiceNotes, scanTurn);
              for (const file of voiceNotes) {
                indexed.delete(file.path);
                skipped.add(file.path);
              }
              if (gone > 0) bumpLibraryVersion({ kind: "tracks" });
            }
            if (music.length > 0) {
              yield* scanTurn;
              yield* store.unskipFiles(music);
              for (const path of music) skipped.delete(path);
            }
            const artwork = yield* runSteps(
              (function* () {
                const rows: IndexedArtwork[] = [];
                for (const row of event.artwork) {
                  rows.push(toIndexedArtwork(row));
                  yield;
                }
                return rows;
              })(),
              scanTurn,
            );
            const {
              changes,
              count,
              ids: batchTrackIds,
              savingMs,
              longestSaveMs,
            } = yield* saveScanBatch(
              store,
              { missing, read, isIndexed: (path) => indexed.has(path) },
              artwork,
              scanTurn,
              ({ starred }) => publishSavedStars(starred),
            );
            missing = changes.unmatched;
            saved += count;
            timings.read += event.tracks.length;
            timings.batches++;
            timings.savingMs += savingMs;
            timings.longestSaveMs = Math.max(timings.longestSaveMs, longestSaveMs);
            savedTrackIds.push(...batchTrackIds);
            yield* runSteps(
              (function* () {
                for (const track of changes.added) {
                  indexed.add(track.path);
                  yield;
                }
                for (const move of changes.moved) {
                  indexed.delete(move.from);
                  indexed.add(move.to.path);
                  yield;
                }
              })(),
              scanTurn,
            );
            if (count > 0) {
              unannounced.push(...batchTrackIds);
              if (scanAnnounceDue({ lastAt: announcedAt, now: Date.now() })) announceSaved();
            }
            return;
          }
          case "Complete":
            return;
        }
      });

    // Assigned from the stream callback; the cast keeps TypeScript from narrowing it to undefined.
    let completed = undefined as Extract<ScanEvent, { _tag: "Complete" }> | undefined;
    yield* scanTurn;
    yield* scanner.scan(roots, excluded, scanKnown, scanTurn, meter.awaitingFiles).pipe(
      Stream.runForEach((event) => {
        meter.filesCame();
        if (event._tag === "Complete") completed = event;
        return Effect.tap(handleEvent(event), () => Effect.sync(meter.awaitingFiles));
      }),
      // A scan that fails or is stopped still has its saved songs shown.
      Effect.onExit((exit) => (Exit.isSuccess(exit) ? Effect.void : Effect.sync(announceSaved))),
    );

    const finished = completed !== undefined && !completed.cancelled;
    const revisions = yield* store.playlistLinkRevisions;
    const end = scanEnd({
      saved,
      gone: finished ? missing.length : 0,
      entriesRevision: revisions.entries,
      linkedRevision: revisions.linked,
      firstScan,
    });
    // Playlists' YT Music entries become the songs this scan (or one cut short) brought in,
    // or the Library songs entries that came meanwhile (a sync, an import) are.
    let linked = 0;
    if (end.linkEntries) {
      yield* turn;
      linked = yield* store.linkPlaylistEntries(RUNNING_VERSION);
    }
    if (completed === undefined || completed.cancelled) {
      announceSaved();
      if (linked > 0) bumpLibraryVersion(ENTRIES_LINKED);
      scanState.set({ status: "idle" });
      return;
    }
    // Also prunes albums and artists that changed tags left empty.
    const missingPaths =
      missing.length === 0
        ? []
        : yield* runSteps(
            (function* () {
              const paths: string[] = [];
              for (const file of missing) {
                paths.push(file.path);
                yield;
              }
              return paths;
            })(),
            turn,
          );
    const refiled = yield* finishScanIndex(store, missingPaths, turn);
    yield* forgetSkippedFiles(store, skippedGone, turn);
    yield* turn;
    yield* store.markScanned(roots, startedAt);
    // Songs whose files are gone left the Library: every screen drops them now, hidden ones too.
    // A folder's first scan that found nothing has Music folders show it scanned ("0 songs").
    // A rescan that changed nothing (the usual return to Wave) has nobody re-read anything.
    // The first scan after an update that splits credits anew changes everyone's artists.
    if (end.announce === "removed" || refiled) bumpLibraryVersion({ kind: "tracks" });
    else if (end.announce === "added")
      bumpLibraryVersion(...scanAddedChanges(savedTrackIds, linked));
    else if (end.announce === "scanned" || linked > 0) {
      bumpLibraryVersion(
        ...(end.announce === "scanned" ? [FOLDERS] : []),
        ...(linked > 0 ? [ENTRIES_LINKED] : []),
      );
    }
    scanState.set({ status: "done", filesFound: completed.filesFound });
    publishScanFinished();
    if (saved > 0) filesAdded();
    const ms = performance.now() - scanStart;
    appLog(
      "info",
      "WaveScan",
      scanTimingsLogLine({
        kind,
        found: completed.filesFound,
        saved,
        ms,
        slice: scanSaveSlice(),
        ...timings,
      }),
    );
    appLog("info", "WaveScan", scanWaitsLogLine({ ...timings, ...meter.waits(), ms }));
  }).pipe(namedWork("scan"));

/** Scans every scan root: in full the first time, incrementally afterwards. */
export const runRescan = Effect.gen(function* () {
  const store = yield* LibraryStore;
  const scanner = yield* NativeScanner;
  yield* startupTurnEffect;
  const folder = yield* scanner.defaultMusicFolder;
  yield* startupTurnEffect;
  const roots = yield* store.ensureDefaultRoot(folder);
  yield* scanFolders(roots.map((root) => root.path));
}).pipe(reportFailures, namedWork("scan"));

/** Scans a newly added root. */
export const runFolderScan = (path: string) => scanFolders([path]).pipe(reportFailures);

export type FolderChoice =
  | { readonly kind: "added"; readonly path: string }
  /** The folder is already indexed through [by] (itself or a parent folder). */
  | { readonly kind: "covered"; readonly by: string }
  | { readonly kind: "cancelled" }
  | { readonly kind: "unsupported" };

/** Lets the owner pick a folder and adds it as a root. The caller starts its scan. */
export const chooseFolder = Effect.gen(function* () {
  const scanner = yield* NativeScanner;
  const store = yield* LibraryStore;
  const pick = yield* scanner.pickFolder;
  if (pick.status !== "picked") return { kind: pick.status } satisfies FolderChoice;
  const plan = planAddRoot(yield* store.listRoots, pick.path);
  if (plan.kind === "covered") return plan satisfies FolderChoice;
  yield* store.addRoot(pick.path, plan.drop);
  yield* refreshDownloadPolicy;
  // Its songs come with the scan the caller starts.
  bumpLibraryVersion(FOLDERS);
  return { kind: "added", path: pick.path } satisfies FolderChoice;
});

/** Removes a root and the songs only it covered. */
export const removeFolder = (path: string) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    yield* store.removeRoot(path);
    yield* refreshDownloadPolicy;
    // The songs only it covered went with it.
    bumpLibraryVersion(FOLDERS, { kind: "tracks" });
  });

export type ExclusionChoice =
  | { readonly kind: "added"; readonly path: string }
  /** The folder isn't inside a music folder. */
  | { readonly kind: "outside" }
  /** The folder is a music folder itself. */
  | { readonly kind: "root" }
  /** The folder is already excluded through [by] (itself or a parent folder). */
  | { readonly kind: "covered"; readonly by: string }
  | { readonly kind: "cancelled" }
  | { readonly kind: "unsupported" };

/** Lets the owner pick a folder to exclude. The caller starts the rescan that drops its songs. */
export const chooseExcludedFolder = Effect.gen(function* () {
  const scanner = yield* NativeScanner;
  const pick = yield* scanner.pickFolder;
  if (pick.status !== "picked") return { kind: pick.status } satisfies ExclusionChoice;
  return yield* excludeFolder(pick.path);
});

/** Excludes the folder [path], unless it can't be. The caller starts the rescan as above. */
export const excludeFolder = (path: string) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const roots = (yield* store.listRoots).map((root) => root.path);
    const plan = planExclusion(roots, yield* store.excludedFolders, path);
    if (plan.kind !== "add") return plan satisfies ExclusionChoice;
    yield* store.addExcludedFolder(path, plan.drop);
    yield* refreshDownloadPolicy;
    bumpLibraryVersion(FOLDERS);
    return { kind: "added", path } satisfies ExclusionChoice;
  });

/** Stops excluding a folder. The caller starts the rescan that brings its songs back. */
export const includeFolder = (path: string) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    yield* store.removeExcludedFolder(path);
    yield* refreshDownloadPolicy;
    bumpLibraryVersion(FOLDERS);
  });
