/**
 * Scan reconciliation: turns what a library scan found into changes to the
 * index. Track identity is the file path, so a file that moved or was renamed
 * would otherwise look like one song removed and another added; matching it
 * (same size + duration + title + artist) to an indexed file the scan no
 * longer finds keeps its row, and with it the play history and favorite.
 *
 * Scans stream their results in batches. The scanner reports the indexed files
 * it no longer finds before any batch, so each batch is reconciled against the
 * files still unmatched after the previous one; whatever stays unmatched when
 * the scan completes is removed.
 */

import { finishSteps } from "./buildSteps.ts";
import { identityKey } from "./library.ts";

/** What a file is recognised by when its path changes. */
export interface IndexedFile {
  readonly path: string;
  readonly sizeBytes: number;
  readonly durationMs: number;
  /** As Wave stores it (Core's `normalizeTrack`). */
  readonly title: string;
  readonly artist: string;
}

export interface ScanReconcileInput<T extends IndexedFile> {
  /** Indexed files the scan didn't find that no earlier batch matched. */
  readonly missing: readonly IndexedFile[];
  /** Files the scanner read in this batch: new, changed or moved. */
  readonly read: readonly T[];
  /** Whether a path is in the index (counting the changes of earlier batches). */
  readonly isIndexed: (path: string) => boolean;
}

export interface TrackMove<T> {
  /** The indexed path the file was found under before. */
  readonly from: string;
  readonly to: T;
}

export interface ScanChanges<T> {
  /** Files new to the library. */
  readonly added: readonly T[];
  /** Indexed files that changed in place. */
  readonly updated: readonly T[];
  /** Indexed files found under a new path. */
  readonly moved: readonly TrackMove<T>[];
  /** Missing files no file in this batch matched; removed once the scan completes. */
  readonly unmatched: readonly IndexedFile[];
}

const signature = (file: IndexedFile): string =>
  [file.sizeBytes, file.durationMs, identityKey(file.title), identityKey(file.artist)].join(
    "\u0000",
  );

/** Reconciles one batch of a scan; see the module comment. */
export const reconcileScan = <T extends IndexedFile>(
  input: ScanReconcileInput<T>,
): ScanChanges<T> => finishSteps(reconcileScanSteps(input));

/**
 * What a scan does last, from the files it [saved] (new, changed or
 * moved) and found [gone], playlists' entries' revision now ([entriesRevision]: it rises with
 * every write to them, a sync's, an import's, a link's), the revision the
 * last whole-Library link left them at ([linkedRevision], kept in the
 * Library's database, so a new process doesn't link again; null when no
 * link has run), and whether a
 * scanned folder had never finished a scan before ([firstScan]).
 */
export interface ScanEnd {
  /**
   * Turn playlists' YT Music entries into the Library songs they are. It
   * reads every song and the entries sharing a title with one, so only when
   * either side changed.
   */
  readonly linkEntries: boolean;
  /**
   * What screens are told: `removed` (songs left, every screen re-reads at
   * once), `added` (taken as a burst), `scanned` (a folder's first scan
   * found nothing: only the folder list, which shows whether a folder was
   * scanned, re-reads), or nothing when the scan changed nothing, the usual
   * rescan on return.
   */
  readonly announce: "added" | "removed" | "scanned" | null;
}

export const scanEnd = ({
  saved,
  gone,
  entriesRevision,
  linkedRevision,
  firstScan,
}: {
  readonly saved: number;
  readonly gone: number;
  readonly entriesRevision: number;
  readonly linkedRevision: number | null;
  readonly firstScan: boolean;
}): ScanEnd => ({
  linkEntries: saved + gone > 0 || entriesRevision !== linkedRevision,
  announce: gone > 0 ? "removed" : saved > 0 ? "added" : firstScan ? "scanned" : null,
});

/** What one scan did and where its time went, for its app log line (#1436). */
export interface ScanTimings {
  readonly kind: "full" | "incremental";
  readonly found: number;
  readonly read: number;
  readonly saved: number;
  readonly batches: number;
  /** From the scan's start to its end. */
  readonly ms: number;
  /** The save transactions, all together, and the longest one. */
  readonly savingMs: number;
  readonly longestSaveMs: number;
  /** Telling the app of each batch's songs (`LibraryChange`), all together, and the longest. */
  readonly announcingMs: number;
  readonly longestAnnounceMs: number;
  /** The files the next save slice takes (`nextScanSaveSlice`). */
  readonly slice: number;
}

// not UI text: the app log's line
const seconds = (ms: number): string => `${(ms / 1000).toFixed(1)} s`;

/**
 * The app log's line once a scan ends: its files, its time, and how much of it
 * went to saving, to telling the app, and to waiting for free turns (the rest:
 * reading files, reconciling, other work ahead of it). Holds no path or title.
 */
// not UI text: the app log's line
export const scanTimingsLogLine = (t: ScanTimings): string =>
  `Scan done (${t.kind}): ${t.found} found, ${t.read} read, ${t.saved} saved in ${t.batches} batches, ` +
  `${seconds(t.ms)}; saves ${seconds(t.savingMs)} (longest ${Math.round(t.longestSaveMs)} ms, ` +
  `slice now ${t.slice}), Library changes ${seconds(t.announcingMs)} ` +
  `(longest ${Math.round(t.longestAnnounceMs)} ms), ` +
  `waiting ${seconds(Math.max(0, t.ms - t.savingMs - t.announcingMs))}`;

/** What a scan's waiting came to, for its second app log line. */
export interface ScanWaits extends Pick<ScanTimings, "ms" | "savingMs" | "announcingMs"> {
  /** With nothing to do but wait for the native scanner to find and read files. */
  readonly readingMs: number;
  /** The turns of the JavaScript thread it took, and how long it waited for them. */
  readonly turns: number;
  readonly turnWaitMs: number;
}

/**
 * The app log's line on what the "waiting" of `scanTimingsLogLine` was: reading files, waiting for
 * turns and the rest (reconciling, other reads). A line of its own, so the other reads as it always
 * did.
 */
// not UI text: the app log's line
export const scanWaitsLogLine = (t: ScanWaits): string => {
  const waiting = Math.max(0, t.ms - t.savingMs - t.announcingMs);
  return (
    `Scan waiting ${seconds(waiting)}: reading files ${seconds(t.readingMs)}, ` +
    `${t.turns} turns ${seconds(t.turnWaitMs)}, ` +
    `other ${seconds(Math.max(0, waiting - t.readingMs - t.turnWaitMs))}`
  );
};

/**
 * Files a scan batch's slice saves per transaction: the scanner hands over
 * up to 500 at once, and saving them in one go holds the JavaScript thread
 * for as long. Measured in docs/performance/315-startup-scheduling.md.
 */
export const SCAN_SAVE_SLICE = 100;

/**
 * How long one save slice should hold the JavaScript thread (#1436): under
 * the 50 ms a block is logged at, with room for the work around it.
 */
export const SCAN_SLICE_BUDGET_MS = 30;

/**
 * The files the next save slice takes, after one that saved `files` in
 * `ms`. Over the budget it shrinks to what fits at that pace, never under one
 * file, so a slow phone still gets through. Under it, it grows: twofold when
 * the slice took half the budget or less (one quick slice can be luck), else
 * by one file, since each save has a cost of its own whatever its files
 * (about 17 ms on the emulator, #1436) and a pace measured per file would
 * never let a one-file slice grow. Never past `SCAN_SAVE_SLICE`.
 */
export const nextScanSaveSlice = (last: {
  readonly files: number;
  readonly ms: number;
}): number => {
  const next =
    last.ms > SCAN_SLICE_BUDGET_MS
      ? Math.floor((last.files * SCAN_SLICE_BUDGET_MS) / last.ms)
      : last.ms * 2 <= SCAN_SLICE_BUDGET_MS
        ? last.files * 2
        : last.files + 1;
  return Math.max(1, Math.min(next, SCAN_SAVE_SLICE));
};

/**
 * A scan's saved batches are told to the app at most this often (#1436,
 * #1457): each Library change has every screen in sight read again and the
 * kept play totals settle again, about 50 s of JS on the emulator, and a
 * scan that announced each batch of 100 waited that long for each. The
 * scan's end names every song it saved, so none waits longer than the scan.
 */
export const SCAN_ANNOUNCE_MS = 15_000;

/**
 * Whether a scan announces the songs it saved so far (with any that waited)
 * at `now`, the last announcement having been at `lastAt` (none yet:
 * undefined, so a first scan's first songs show at once).
 */
export const scanAnnounceDue = ({
  lastAt,
  now,
}: {
  readonly lastAt: number | undefined;
  readonly now: number;
}): boolean => lastAt === undefined || now - lastAt >= SCAN_ANNOUNCE_MS;

/** One transaction's worth of a scan batch: its files, and the moves to them. */
export interface ScanSaveSlice<T> {
  readonly tracks: readonly T[];
  /** Applied before the slice's files are saved, so a moved file keeps its row. */
  readonly moves: readonly { readonly from: string; readonly to: string }[];
}

/**
 * Splits what [changes] saves into slices of at most [size] files (added,
 * then updated, then moved), each carrying the moves to its own files, in
 * the batch's order. Each slice stands alone: a scan stopped between slices
 * leaves the rest unsaved, and the next scan reads those files again.
 */
export const scanSaveSlices = <T extends IndexedFile>(
  changes: ScanChanges<T>,
  size: number = SCAN_SAVE_SLICE,
): ScanSaveSlice<T>[] => [...scanSaveSliceSteps(changes, () => size)];

/**
 * `scanSaveSlices` one slice at a time, asking [size] for each slice's size
 * once the one before it was taken: the caller times each save and sizes the
 * next by it (`nextScanSaveSlice`).
 */
export function* scanSaveSliceSteps<T extends IndexedFile>(
  changes: ScanChanges<T>,
  size: () => number,
): Generator<ScanSaveSlice<T>, void> {
  const tracks = [...changes.added, ...changes.updated, ...changes.moved.map((move) => move.to)];
  const movedFrom = new Map(changes.moved.map((move) => [move.to, move.from]));
  let start = 0;
  while (start < tracks.length) {
    const slice = tracks.slice(start, start + Math.max(1, size()));
    start += slice.length;
    yield {
      tracks: slice,
      moves: slice.flatMap((track) => {
        const from = movedFrom.get(track);
        return from === undefined ? [] : [{ from, to: track.path }];
      }),
    };
  }
}

/** Same reconciliation, with a resumable boundary per input file. */
export function* reconcileScanSteps<T extends IndexedFile>(
  input: ScanReconcileInput<T>,
): Generator<void, ScanChanges<T>> {
  const candidates = new Map<string, { files: IndexedFile[]; next: number }>();
  for (const file of input.missing) {
    const key = signature(file);
    const group = candidates.get(key) ?? { files: [], next: 0 };
    group.files.push(file);
    candidates.set(key, group);
    yield;
  }
  const added: T[] = [];
  const updated: T[] = [];
  const moved: TrackMove<T>[] = [];
  for (const file of input.read) {
    if (input.isIndexed(file.path)) {
      updated.push(file);
      yield;
      continue;
    }
    const group = candidates.get(signature(file));
    const match = group?.files[group.next++];
    if (match === undefined) added.push(file);
    else moved.push({ from: match.path, to: file });
    yield;
  }
  const matched = new Set<string>();
  for (const move of moved) {
    matched.add(move.from);
    yield;
  }
  const unmatched: IndexedFile[] = [];
  for (const file of input.missing) {
    if (!matched.has(file.path)) unmatched.push(file);
    yield;
  }
  return {
    added,
    updated,
    moved,
    unmatched,
  };
}
