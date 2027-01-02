/** Production startup work, with injectable free turns for desktop work-count/clock tests. */
import {
  finishPlaylistImportSteps,
  isVoiceNoteOrRecording,
  libraryImportFinderSteps,
  unsearchedSongJob,
  reconcileScanSteps,
  replacementDuplicatesSteps,
  downloadDuplicatesSteps,
  albumVersionDuplicatesSteps,
  replacementDuplicateFixSteps,
  nextScanSaveSlice,
  scanSaveSliceSteps,
  SCAN_SAVE_SLICE,
  type ScanReconcileInput,
  type DuplicateKind,
  type DuplicateOutcome,
  type NewFavoriteWithoutFile,
  type ReplacementDuplicate,
  type PlaylistImport,
  type YtAlbumSong,
  type YtLibraryFavorites,
  type YtSong,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { runSteps, type Turn } from "../lib/stepped.ts";
import type { SkippedFile } from "@wave/client/db/skippedFiles";
import type { LibraryStore } from "./LibraryStore.ts";
import type { IndexedArtwork, IndexedKnownFile, IndexedTrack } from "@wave/client";
import type { KnownFile } from "./NativeScanner.ts";

/**
 * Rows one startup write takes: Core's scan save slice. A turn holds one such
 * transaction, so a long list costs a turn per hundred rows, not per row.
 */
const STARTUP_WRITE_ROWS = SCAN_SAVE_SLICE;

/** Resumes the imports Wave from before kept going on, giving each current one its own startup turn. */
export async function resumePlaylistImportJobs<S extends YtSong>(
  jobs: readonly PlaylistImport<S>[],
  ports: {
    readonly current: (job: PlaylistImport<S>) => boolean;
    readonly turn: () => Promise<void>;
    readonly resume: (job: PlaylistImport<S>) => Promise<void>;
  },
): Promise<void> {
  for (const job of jobs) {
    if (job.state.kind !== "importing" || !ports.current(job)) continue;
    await ports.turn();
    if (ports.current(job)) await ports.resume(job);
  }
}

const slices = <A>(rows: readonly A[]): A[][] => {
  const parts: A[][] = [];
  for (let start = 0; start < rows.length; start += STARTUP_WRITE_ROWS)
    parts.push(rows.slice(start, start + STARTUP_WRITE_ROWS));
  return parts;
};

/**
 * Appends the import's songs a 100-song transaction per turn (ti appended them in one);
 * a resumed import's held songs are skipped by the append itself.
 */
export const finishLinkImport = (
  store: LibraryStore["Service"],
  job: PlaylistImport<YtAlbumSong>,
  turn: Turn,
  current: () => boolean = () => true,
  /** Hears each slice's entries, once they're in. */
  saved: (itemIds: readonly number[]) => void = () => {},
  /** Hears how many of the songs going in have landed, of how many: before the first slice and after each. */
  added: (done: number, total: number) => void = () => {},
) =>
  Effect.gen(function* () {
    const finished = yield* runSteps(finishPlaylistImportSteps(job), turn);
    const total = finished.songs.length;
    let done = 0;
    if (current()) added(done, total);
    for (const songs of slices(finished.songs)) {
      yield* turn;
      if (!current()) return null;
      const { itemIds } = yield* store.addToPlaylist(job.playlistId, songs);
      saved(itemIds);
      done += songs.length;
      added(done, total);
    }
    return current() ? finished.job : null;
  });

/**
 * Liked Songs' stars, then its favorites without a file, a 100-row write per turn.
 * Favoriting never downloads: nothing is queued. False when [current] says the
 * read left the batch meanwhile.
 */
export const dispatchLibraryFavorites = async (
  favorites: YtLibraryFavorites,
  ports: {
    readonly turn: () => Promise<void>;
    readonly current: () => boolean;
    readonly star: (trackIds: readonly number[]) => Promise<void>;
    readonly starWithoutFile: (favorites: readonly NewFavoriteWithoutFile[]) => Promise<void>;
  },
): Promise<boolean> => {
  for (const ids of slices(favorites.star)) {
    await ports.turn();
    if (!ports.current()) return false;
    await ports.star(ids);
  }
  for (const withoutFile of slices(favorites.withoutFile)) {
    await ports.turn();
    if (!ports.current()) return false;
    await ports.starWithoutFile(withoutFile);
  }
  return true;
};

/**
 * Leaves the voice notes [files] out of the Library (`LibraryStore.skipFiles`),
 * a 100-file write per turn. Resolves to how many indexed songs left.
 */
export const skipVoiceNoteFiles = (
  store: LibraryStore["Service"],
  files: readonly SkippedFile[],
  turn: Turn,
) =>
  Effect.gen(function* () {
    let left = 0;
    for (const part of slices(files)) {
      yield* turn;
      left += yield* store.skipFiles(part);
    }
    return left;
  });

/** Forgets the skipped files at [paths] (`LibraryStore.unskipFiles`), a 100-file write per turn. */
export const forgetSkippedFiles = (
  store: LibraryStore["Service"],
  paths: readonly string[],
  turn: Turn,
) =>
  Effect.gen(function* () {
    for (const part of slices(paths)) {
      yield* turn;
      yield* store.unskipFiles(part);
    }
  });

/**
 * Source SQLite read is indivisible; building the membership index yields per file.
 * [skipVoiceNotes] (Settings › Library's switch): indexed voice notes and recordings
 * (Core's `isVoiceNoteOrRecording`) leave the Library first, a 100-file write per turn,
 * and the files scans left out join [scanKnown], so the native scan passes over them
 * unread while they're unchanged. [left]: how many songs left.
 */
export const readScanIndex = (
  store: LibraryStore["Service"],
  roots: readonly string[],
  turn: Turn,
  skipVoiceNotes = false,
) =>
  Effect.gen(function* () {
    yield* turn;
    const files = yield* store.knownFiles(roots);
    const { known, voiceNotes } = skipVoiceNotes
      ? yield* runSteps(
          (function* () {
            const kept: IndexedKnownFile[] = [];
            const notes: SkippedFile[] = [];
            for (const file of files) {
              if (isVoiceNoteOrRecording(file, roots)) {
                notes.push({
                  path: file.path,
                  sizeBytes: file.sizeBytes,
                  modifiedAt: file.modifiedAt,
                });
              } else kept.push(file);
              yield;
            }
            return { known: kept, voiceNotes: notes };
          })(),
          turn,
        )
      : { known: files, voiceNotes: [] };
    const left = yield* skipVoiceNoteFiles(store, voiceNotes, turn);
    let skippedFiles: readonly SkippedFile[] = [];
    if (skipVoiceNotes) {
      yield* turn;
      skippedFiles = yield* store.skippedFiles(roots);
    }
    const { indexed, skipped, scanKnown, stale } = yield* runSteps(
      (function* () {
        const paths = new Set<string>();
        const skippedPaths = new Set<string>();
        const compared: KnownFile[] = [];
        // Skipped once, then indexed while the switch was off and music by the rule.
        const indexedSkipped: string[] = [];
        for (const file of known) {
          paths.add(file.path);
          compared.push(file);
          yield;
        }
        for (const file of skippedFiles) {
          if (paths.has(file.path)) indexedSkipped.push(file.path);
          else {
            skippedPaths.add(file.path);
            compared.push(file);
          }
          yield;
        }
        return {
          indexed: paths,
          skipped: skippedPaths,
          scanKnown: compared,
          stale: indexedSkipped,
        };
      })(),
      turn,
    );
    yield* forgetSkippedFiles(store, stale, turn);
    return { known, indexed, skipped, scanKnown, left };
  });

/**
 * How many files a scan save slice takes (#1436): each save's time sizes the
 * next to Core's slice budget (`nextScanSaveSlice`), so a slow phone saves
 * fewer files per turn and a fast one up to `SCAN_SAVE_SLICE`.
 */
export interface ScanSavePace {
  readonly size: () => number;
  readonly took: (files: number, ms: number) => void;
  readonly now: () => number;
}

/** A pace that starts at [first] files and times saves on [now]. */
export const scanSavePace = (
  now: () => number = () => performance.now(),
  first: number = FIRST_SCAN_SAVE_SLICE,
): ScanSavePace => {
  let size = first;
  return {
    size: () => size,
    took: (files, ms) => {
      if (files > 0) size = nextScanSaveSlice({ files, ms });
    },
    now,
  };
};

/**
 * The first slice of the app's pace: two files, under Core's slice budget on
 * the emulator even before the connection is warm (25 took 314 ms there);
 * the pace doubles it while saves stay well under the budget
 * (docs/performance/1436-scan-js.md).
 */
const FIRST_SCAN_SAVE_SLICE = 2;

/** The app's pace, kept from batch to batch and scan to scan. */
const appScanSavePace = scanSavePace();

/**
 * Reconciliation in steps, then save slices sized by [pace] (the batch's
 * artwork with the first) as one transaction per turn.
 */
export const saveScanBatch = (
  store: LibraryStore["Service"],
  input: ScanReconcileInput<IndexedTrack>,
  artwork: readonly IndexedArtwork[],
  turn: Turn,
  saved: (batch: {
    readonly starred: readonly number[];
    readonly trackIds: readonly number[];
  }) => void = () => {},
  pace: ScanSavePace = appScanSavePace,
) =>
  Effect.gen(function* () {
    const changes = yield* runSteps(reconcileScanSteps(input), turn);
    let count = 0;
    const ids: number[] = [];
    let index = 0;
    // The save transactions' time, for the scan's log line.
    const timed = { savingMs: 0, longestSaveMs: 0 };
    for (const slice of scanSaveSliceSteps(changes, pace.size)) {
      yield* turn;
      const result = yield* saveSlice(store, slice, index === 0 ? artwork : [], pace, timed);
      saved(result);
      ids.push(...result.trackIds);
      count += slice.tracks.length;
      index++;
    }
    // New artwork alone (files that were read but saved nothing) still gets saved.
    if (index === 0 && artwork.length > 0) {
      yield* turn;
      saved(yield* saveSlice(store, { tracks: [], moves: [] }, artwork, pace, timed));
    }
    return { changes, count, ids, ...timed };
  });

/** One slice's transaction, timed for [pace] and [timed]. Its artwork goes before any file that shows it. */
const saveSlice = (
  store: LibraryStore["Service"],
  slice: {
    readonly tracks: readonly IndexedTrack[];
    readonly moves: readonly { from: string; to: string }[];
  },
  artwork: readonly IndexedArtwork[],
  pace: ScanSavePace,
  timed: { savingMs: number; longestSaveMs: number },
) =>
  Effect.gen(function* () {
    const start = pace.now();
    const result = yield* store.saveBatch(slice.tracks, artwork, slice.moves, {
      linkEntries: false,
    });
    const ms = pace.now() - start;
    pace.took(slice.tracks.length, ms);
    timed.savingMs += ms;
    timed.longestSaveMs = Math.max(timed.longestSaveMs, ms);
    return result;
  });

/** Counts a scan's turns and tells what it waited for, for the scan's second log line (`scanWaitsLogLine`). */
export const meterScan = (now: () => number = () => performance.now()) => {
  let turns = 0;
  let turnWaitMs = 0;
  let readingMs = 0;
  let asked: { readonly at: number; readonly turnWaitMs: number } | null = null;
  return {
    /** [turn], counted. */
    counted: (turn: Turn): Turn =>
      Effect.suspend(() => {
        const at = now();
        return Effect.tap(turn, () =>
          Effect.sync(() => {
            turns++;
            turnWaitMs += now() - at;
          }),
        );
      }),
    /** The scan has nothing to do until the native scanner's next event. */
    awaitingFiles: (): void => {
      asked = { at: now(), turnWaitMs };
    },
    /** That event came. Turns waited for meanwhile (the native scan's start) aren't reading. */
    filesCame: (): void => {
      if (asked !== null) readingMs += now() - asked.at - (turnWaitMs - asked.turnWaitMs);
      asked = null;
    },
    waits: () => ({ readingMs, turns, turnWaitMs }),
  };
};

/** The files the app's next scan save slice takes, for the scan's log line. */
export const scanSaveSlice = (): number => appScanSavePace.size();

/** Pair source SQL and one pair's native audio read/atomic history merge are indivisible. */
export const checkDuplicateFiles = (
  store: LibraryStore["Service"],
  turn: Turn,
  lengths: (paths: readonly string[]) => Effect.Effect<readonly (number | null)[], unknown>,
) =>
  Effect.gen(function* () {
    yield* turn;
    const files = yield* store.duplicateCheckFiles;
    const pairs = yield* runSteps(replacementDuplicatesSteps(files), turn);
    const downloadPairs = yield* runSteps(downloadDuplicatesSteps(files, pairs), turn);
    const albumPairs = yield* runSteps(
      albumVersionDuplicatesSteps(files, [...pairs, ...downloadPairs]),
      turn,
    );
    const changed: number[] = [];
    const fixAll = (found: readonly ReplacementDuplicate[], kind: DuplicateKind) =>
      Effect.gen(function* () {
        const outcomes: { pair: ReplacementDuplicate; outcome: DuplicateOutcome }[] = [];
        for (const pair of found) {
          yield* turn;
          const read = yield* lengths([pair.old.path, pair.new.path]);
          yield* turn;
          const fix = yield* runSteps(
            replacementDuplicateFixSteps(
              pair,
              { old: read[0] ?? null, new: read[1] ?? null },
              kind,
            ),
            turn,
          );
          yield* turn;
          if (fix.kind === "leave") {
            outcomes.push({ pair, outcome: fix });
            continue;
          }
          const fixed = yield* store.fixReplacementDuplicate(fix);
          outcomes.push({ pair, outcome: fixed ? fix : { kind: "leave", reason: "changed" } });
          if (fixed) changed.push(fix.keep.id, fix.drop.id);
        }
        return outcomes;
      });
    const outcomes = yield* fixAll(pairs, "replacement");
    // Songs an import downloaded though the Library had them (Core's `downloadDuplicates`).
    const downloads = yield* fixAll(downloadPairs, "download");
    // Music videos the Library has on an album (Core's `albumVersionDuplicates`).
    const albumVersions = yield* fixAll(albumPairs, "albumVersion");
    return { outcomes, downloads, albumVersions, changed };
  });

/** Build the three native scanner columns in budgeted CPU steps, before its indivisible bridge call. */
export const scanInputColumns = (
  known: readonly { path: string; sizeBytes: number; modifiedAt: number }[],
  turn: Turn,
) =>
  runSteps(
    (function* () {
      const paths: string[] = [],
        sizes: number[] = [],
        modified: number[] = [];
      for (const file of known) {
        paths.push(file.path);
        sizes.push(file.sizeBytes);
        modified.push(file.modifiedAt);
        yield;
      }
      return { paths, sizes, modified };
    })(),
    turn,
  );

/**
 * A completed scan's cleanup, as on ti: the files gone, then the albums, credits and
 * artist images that saves left (a download's included). The store skips it when
 * nothing was written since its last one. Answers whether every credit was filed again.
 */
export const finishScanIndex = (
  store: LibraryStore["Service"],
  missing: readonly string[],
  turn: Turn,
) =>
  Effect.gen(function* () {
    const size = 16;
    const paths = missing.length > size ? yield* store.orderVanishedFiles(missing) : missing;
    // Even an unchanged scan has a final cleanup turn.
    for (let start = 0; ; start += size) {
      yield* turn;
      const more = start + size < paths.length;
      const refiled = yield* store.filesGone(paths.slice(start, start + size), more);
      if (!more) return refiled;
    }
  });

/** A filled import prepares Library membership before handing entries to the download service. */
export const readImportDownloadInput = (
  store: LibraryStore["Service"],
  playlistId: number,
  turn: Turn,
  current: () => boolean = () => true,
) =>
  Effect.gen(function* () {
    yield* turn;
    if (!current()) return null;
    const detail = yield* store.getPlaylist(playlistId);
    if (detail === null || detail.items.length === 0) return null;
    yield* turn;
    if (!current()) return null;
    const library = yield* store.listSongs;
    const find = yield* runSteps(libraryImportFinderSteps(library), turn);
    const matched = yield* runSteps(
      (function* () {
        const ids = new Set<string>();
        for (const entry of detail.items) {
          if (entry.source !== "library") {
            const song = entry.source === "stream" ? entry.song : unsearchedSongJob(entry.song);
            if ((yield* find(song)) !== null) ids.add(song.videoId);
          }
          yield;
        }
        return ids;
      })(),
      turn,
    );
    yield* turn;
    return current()
      ? { detail, inLibrary: (song: { readonly videoId: string }) => matched.has(song.videoId) }
      : null;
  });
