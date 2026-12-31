/**
 * Library health (Settings › Library): Core's counts (`libraryHealth`) kept in memory with the
 * rows its lists show, the Leave as is marks, and the page's own state around the Fix Songs
 * runs it starts. Counting reads the index only (no network). It is redone after a scan that
 * changed the Library, a download and a Fix Songs run, off the tap path; on opening only when
 * something else changed the Library since. During a run, the songs it writes are read again on their own, so the
 * counts fall as it goes. The page and its lists draw from memory and open at once (#1599).
 * Music Videos' Swap for the Original runs here too (`swapForOriginal`).
 */
import {
  HEALTH_PROBLEMS,
  ONLINE_PROBLEMS,
  NO_HEALTH_RUN,
  bestCopy,
  coverAlbums,
  createHealthRepairs,
  duplicatesResolved,
  duplicateGroupKey,
  duplicatesToTrash,
  duplicateMerge,
  healthAfterChange,
  healthFixStarted,
  healthGapsToLog,
  healthPatch,
  healthRunEnded,
  healthVideoOriginal,
  healthWithCopies,
  libraryHealth,
  liveHealthMarks,
  markHealth,
  unmarkHealth,
  videoSwapCancelled,
  type DuplicateChoice,
  type DuplicateCopy,
  type HealthGapsLogged,
  type HealthProblem,
  type HealthRepairs,
  type RepairSongs,
  type HealthRunEnd,
  type HealthRunState,
  type HealthSong,
  type LibraryHealth,
  type TrashAnswer,
  type VideoSwapRun,
  type YtAlbumSong,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useSyncExternalStore } from "react";
import type { AlbumRow, SongRow } from "@wave/client";
import type { DuplicateGroupsMerged, MovedHistory } from "@wave/client/db/replacementDuplicates";

import { makeExternalStore } from "@wave/client/externalStore";
import { whenFree } from "@/lib/backgroundWork";
import { persistedSetting } from "@/lib/persistedSetting";
import { appLog } from "@/log/appLog";
import { currentLocalisation } from "@/localisation/localisation";
import { showToast } from "@/overlay/toast";
import { WaveNative, connectivityNow, subscribeConnectivity } from "@/native/waveNative";
import { downloadYtSongAndWait } from "@/ytmusic/YtDownloads";

import { autoFixing } from "./autoFix";
import { leaveLibrary } from "./deleteSongs";
import { deleteFilesOrFailed } from "./fileDeletions";
import {
  cancelledRunEnding,
  fixSongs,
  fixSongsRun,
  onFixSongsRunEnd,
  onSongLookedUp,
  takeInstrumentals,
} from "./findLyricsAndGenre";
import { healthMarks as marks } from "./healthMarks";
import { onLibraryChange, onScanFinished } from "./libraryChanges";
import { scanState } from "./LibraryScan";
import { LibraryStore } from "./LibraryStore";
import { followPlaylistHealth } from "./playlistHealth";
import { appRuntime } from "./runtime";
import { runVideoSwap, type LandedOriginal, type SwapVideo } from "./videoSwapRun";

const TAG = "LibraryHealth";

/** A Library file as the page holds it: Core's view plus what its lists show. */
export interface HealthFile extends HealthSong {
  readonly videoId?: string | null;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly bitrateKbps: number | null;
  readonly sizeBytes: number;
}

/** A duplicate copy's plays, star and playlists, as the index holds them. */
interface CopyDetail {
  readonly id: number;
  readonly plays: number;
  readonly favorite: boolean;
  readonly playlists: readonly { readonly id: number; readonly name: string }[];
}

/**
 * What the lists show, read with the count: the songs of No Genre, No Lyrics, No Year or
 * Track and Left as Is (the app's song rows), No Cover's albums, and the duplicates' copies.
 */
interface HealthRows {
  readonly songs: ReadonlyMap<number, SongRow>;
  readonly albums: ReadonlyMap<number, AlbumRow>;
  readonly copies: ReadonlyMap<number, CopyDetail>;
}

/** A music video of the count with the original it swaps for (Music Videos' list). */
export interface HealthVideo {
  readonly file: HealthFile;
  readonly original: YtAlbumSong;
}

/** A count as it's written: what it counted, before the lists' derived rows. */
type HealthCountInput =
  | { readonly status: "counting"; readonly total: number | null }
  | {
      readonly status: "ready";
      readonly files: readonly HealthFile[];
      readonly health: LibraryHealth;
      readonly rows: HealthRows;
    };

/**
 * The count: not read yet, or read with the files it came from, its lists' rows and Music
 * Videos' videos by id, each with its original (worked out when the count is written: off the
 * tap path).
 */
export type HealthCountState =
  | Extract<HealthCountInput, { status: "counting" }>
  | (Extract<HealthCountInput, { status: "ready" }> & {
      readonly videos: ReadonlyMap<number, HealthVideo>;
    });

/**
 * [count] with Music Videos' videos worked out, or [previous]'s kept when it counted the same
 * files and videos (Leave as Is on another problem, say).
 */
const withVideos = (count: HealthCountInput, previous: HealthCountState): HealthCountState => {
  if (count.status !== "ready") return count;
  const ids = count.health.counts.videos.ids;
  if (
    previous.status === "ready" &&
    previous.files === count.files &&
    sameIds(previous.health.counts.videos.ids, ids)
  )
    return { ...count, videos: previous.videos };
  const counted = new Set(ids);
  const videos = new Map<number, HealthVideo>();
  for (const file of count.files) {
    if (!counted.has(file.id)) continue;
    const original = healthVideoOriginal(file);
    if (original !== null) videos.set(file.id, { file, original });
  }
  return { ...count, videos };
};

const sameIds = (a: readonly number[], b: readonly number[]): boolean =>
  a === b || (a.length === b.length && a.every((id, i) => id === b[i]));

const countStore = makeExternalStore<HealthCountState>({ status: "counting", total: null });

/** The count's store; each count written gets its videos worked out then. */
const countState = {
  ...countStore,
  set: (next: HealthCountInput): void => countStore.set(withVideos(next, countStore.get())),
};

/** The count as the page reads it; the canvas sets it for states the snapshot lacks. */
export const healthCountStore = countState;

/**
 * The page's state around the runs it starts (Core's `HealthRunState`), the phone's network
 * (null: follow it), whether duplicates are being resolved, and per duplicate group the copy a
 * tap on Goes chose to keep.
 */
export interface HealthView {
  readonly run: HealthRunState;
  readonly online: boolean | null;
  /** A Keep the Best under way: another waits for it, and Goes changes nothing meanwhile. */
  readonly resolvingDuplicates: boolean;
  /** Per duplicate group (Core's `duplicateGroupKey`: its lowest id), the copy a tap on Goes chose to keep. */
  readonly kept: ReadonlyMap<number, number>;
}

export const healthView = makeExternalStore<HealthView>({
  run: NO_HEALTH_RUN,
  online: null,
  resolvingDuplicates: false,
  kept: new Map(),
});

export const useHealthView = (): HealthView =>
  useSyncExternalStore(healthView.subscribe, healthView.get);

export const useHealthCount = (): HealthCountState =>
  useSyncExternalStore(countState.subscribe, countState.get);

const repairs = createHealthRepairs(Date.now);

/** Each problem's repair (Core's `createHealthRepairs`), for its row's label; the canvas sets it. */
export const healthRepairs = makeExternalStore<HealthRepairs>({});

export const useHealthRepairs = (): HealthRepairs =>
  useSyncExternalStore(healthRepairs.subscribe, healthRepairs.get);

/** The page is left: what was repaired in full no longer says so. */
export const forgetDoneRepairs = (): void => {
  repairs.forgetDone();
  healthRepairs.set(repairs.now());
};

const connectivity = (): boolean => connectivityNow()?.online ?? true;

/** Whether the phone is online, as the page sees it. */
export const useHealthOnline = (): boolean => {
  const phone = useSyncExternalStore(subscribeConnectivity, connectivity);
  const view = useHealthView();
  return view.online ?? phone;
};

/** Whether a Fix Songs run the page started goes on: the page follows it. */
export const healthRunning = (view: HealthView, run = fixSongsRun.get()): boolean =>
  run.status === "running" && Object.keys(view.run.sent).length > 0;

const run = <A>(use: (store: LibraryStore["Service"]) => Effect.Effect<A, unknown>): Promise<A> =>
  appRuntime.runPromise(
    Effect.gen(function* () {
      return yield* use(yield* LibraryStore);
    }),
  );

/** The ids each list shows rows for, by kind of row. */
const rowIds = (health: LibraryHealth, files: readonly HealthFile[]) => {
  const songs = new Set<number>();
  for (const problem of ["genre", "lyrics", "place"] as const)
    for (const id of health.counts[problem].ids) songs.add(id);
  for (const problem of HEALTH_PROBLEMS)
    for (const id of health.counts[problem].left) songs.add(id);
  const albumOf = new Map(files.map((file) => [file.id, file.albumId]));
  const albums = new Set(coverAlbums(health, files).map((album) => album.albumId));
  for (const id of health.counts.cover.left) {
    const album = albumOf.get(id);
    if (album !== undefined) albums.add(album);
  }
  return {
    songs: [...songs],
    albums: [...albums],
    copies: health.duplicates.flatMap((group) => group.ids),
  };
};

/** Reads the rows [health]'s lists show. */
const readRows = async (
  health: LibraryHealth,
  files: readonly HealthFile[],
): Promise<HealthRows> => {
  const ids = rowIds(health, files);
  const read = await run((store) =>
    Effect.all({
      songs: ids.songs.length === 0 ? Effect.succeed([]) : store.songsWithIds(ids.songs),
      albums: ids.albums.length === 0 ? Effect.succeed([]) : store.albumsByIds(ids.albums),
      copies: ids.copies.length === 0 ? Effect.succeed([]) : store.duplicateCopyDetails(ids.copies),
    }),
  );
  return {
    songs: new Map(read.songs.map((song) => [song.id, song])),
    albums: new Map(read.albums.map((album) => [album.id, album])),
    copies: new Map(read.copies.map((copy) => [copy.id, copy])),
  };
};

/** The marks still standing over [files]: one whose problem is gone goes too. */
const liveMarks = (files: readonly HealthFile[]): ReadonlySet<string> => {
  const live = liveHealthMarks(files, marks.get());
  if (live.size !== marks.get().size) marks.set(live);
  return live;
};

/** A duplicate copy of [file] as Keep the Best weighs it, with what the count read of it. */
const healthCopy = (file: HealthFile, detail: CopyDetail | undefined): HealthCopy => ({
  id: file.id,
  path: file.path,
  bitrateKbps: file.bitrateKbps,
  sizeBytes: file.sizeBytes,
  plays: detail?.plays ?? 0,
  favorite: detail?.favorite ?? false,
  playlists: detail?.playlists.map((p) => p.id) ?? [],
  playlistNames: detail?.playlists.map((p) => p.name) ?? [],
});

/** The duplicate copies [rows] read, by id: what decides the copy each group spares. */
const healthCopies = (files: readonly HealthFile[], rows: HealthRows): Map<number, HealthCopy> => {
  const copies = new Map<number, HealthCopy>();
  if (rows.copies.size === 0) return copies;
  for (const file of files) {
    const detail = rows.copies.get(file.id);
    if (detail !== undefined) copies.set(file.id, healthCopy(file, detail));
  }
  return copies;
};

/** [files] counted with the marks standing and the copies [rows] read. */
const countOf = (files: readonly HealthFile[], rows: HealthRows): LibraryHealth =>
  libraryHealth(files, liveMarks(files), healthCopies(files, rows));

/**
 * Counts [files] (or takes [health]) and reads what the lists show of them. The duplicates'
 * copies, read then, decide which copy of each the share spares.
 */
const countRows = async (
  files: readonly HealthFile[],
  health?: LibraryHealth,
  spent?: { countingMs: number },
): Promise<HealthCountInput> => {
  let at = performance.now();
  const counted = health ?? libraryHealth(files, liveMarks(files));
  if (spent !== undefined) spent.countingMs += performance.now() - at;
  const rows = await readRows(counted, files);
  at = performance.now();
  const next: HealthCountInput = {
    status: "ready",
    files,
    health: health ?? healthWithCopies(counted, healthCopies(files, rows)),
    rows,
  };
  if (spent !== undefined) spent.countingMs += performance.now() - at;
  return next;
};

/**
 * Counts [files] (or takes [health], which the canvas sets for states the snapshot lacks) and
 * reads what the lists show of them; the page shows them once read.
 */
export const showHealthOf = async (
  files: readonly HealthFile[],
  health?: LibraryHealth,
): Promise<void> => countState.set(await countRows(files, health));

/*
 * Every write to the count makes a new state. One that read the index or the rows before
 * awaiting lands only while the count still holds the state it started from; otherwise
 * something wrote meanwhile (a Leave as Is, a resolved duplicate, a run's songs, another count)
 * and it goes again from that.
 */

/** Whether something changed the Library since the last count, which opening counts again. */
let stale = false;
let counted = false;
let counting: Promise<void> | null = null;
let countAgain = false;

/** What asked for a count, for its timing line in the app log (#2436). */
export type HealthCountCause =
  | "startup"
  | "open"
  | "scan"
  | "downloads"
  | "Fix Songs run"
  | "duplicates"
  | "originals"
  | "videos"
  | "asked";

/** The last gaps line written, kept across restarts: an unchanged Library doesn't repeat it. */
const gapsLogged = persistedSetting<HealthGapsLogged | null>({
  key: "health.gapsLogged",
  read: (raw) => {
    try {
      const last = JSON.parse(raw ?? "null") as Partial<HealthGapsLogged> | null;
      if (typeof last?.line === "string" && typeof last.at === "number")
        return { line: last.line, at: last.at };
    } catch {
      // Storage was damaged: the next count writes its line.
    }
    return null;
  },
  write: (last) => JSON.stringify(last),
});

/** Says in the app log what the Library lacks, when that changed since it was last said (#2926). */
const logGaps = (health: LibraryHealth): void => {
  const next = healthGapsToLog(health, gapsLogged.get(), Date.now());
  if (next === null) return;
  appLog("info", TAG, next.line);
  gapsLogged.set(next);
};

const roundedMs = (ms: number): number => Math.round(ms);

/**
 * Counts the Library from the index, now; one count at a time (one asked meanwhile follows).
 * Each count writes one timing line: its total, the index read and the lists' rows (off the JS
 * thread), and the counting itself (on it). One that lands says the gaps left too (`logGaps`).
 */
export const countLibraryHealth = (cause: HealthCountCause = "asked"): Promise<void> => {
  if (counting !== null) {
    countAgain = true;
    return counting;
  }
  counting = (async () => {
    do {
      countAgain = false;
      stale = false;
      const from = countState.get();
      try {
        const started = performance.now();
        const files = await run((store) => store.listLibraryHealthSongs);
        const readMs = performance.now() - started;
        const spent = { countingMs: 0 };
        const next = await countRows(files, undefined, spent);
        const totalMs = performance.now() - started;
        // not UI text: the app log's timing line
        appLog(
          "info",
          TAG,
          `Counted ${files.length} songs after ${cause} in ${roundedMs(totalMs)} ms: index read ${roundedMs(readMs)} ms, counting ${roundedMs(spent.countingMs)} ms on JS, rows ${roundedMs(totalMs - readMs - spent.countingMs)} ms`,
        );
        if (countState.get() === from) {
          if (next.status === "ready") logGaps(next.health);
          countState.set(next);
          counted = true;
        } else countAgain = true;
      } catch (error) {
        stale = true;
        appLog("warn", TAG, `Couldn't count Library health: ${String(error)}`);
      }
    } while (countAgain);
    counting = null;
    // A run's songs written during the count: read again now, on top of it.
    if (patchIds.size > 0) patchSongs([]);
  })();
  return counting;
};

/**
 * Counts on the next free turn: off the tap path. [due] says then whether the count is still
 * needed: one that only fills memory (startup, opening) isn't, once a count ran or runs.
 */
const countWhenFree = (cause: HealthCountCause, due: () => boolean = () => true): Promise<void> =>
  new Promise((resolve) =>
    whenFree(() => {
      if (due()) void countLibraryHealth(cause).then(resolve);
      else resolve();
    }, "libraryHealth"),
  );

/** Whether opening needs a count: nothing in memory yet, or the Library changed since. */
const countDue = (): boolean => counting === null && (!counted || (stale && !scanning()));

/**
 * Whether a scan's end needs a count: the scan changed the Library (its changes left the count
 * stale), or nothing is counted nor counting yet. A rescan that found every file as it was
 * announces nothing, so the count from startup stands (#2436).
 */
const scanCountDue = (): boolean => stale || (!counted && counting === null);

/** Downloads land in bursts: the count waits until they've been quiet this long. */
const DOWNLOADS_QUIET_MS = 3000;
let downloadsTimer: ReturnType<typeof setTimeout> | null = null;

const countAfterDownloads = (): void => {
  if (downloadsTimer !== null) clearTimeout(downloadsTimer);
  downloadsTimer = setTimeout(() => {
    downloadsTimer = null;
    void countWhenFree("downloads");
  }, DOWNLOADS_QUIET_MS);
};

/** A run writes a song at most every 400 ms: its songs are read again at most this often. */
const PATCH_EVERY_MS = 1000;
let patchIds = new Set<number>();
let patchTimer: ReturnType<typeof setTimeout> | null = null;

/** Reads the songs a run wrote again, so their counts fall as it goes. */
const patchSongs = (ids: readonly number[]): void => {
  for (const id of ids) patchIds.add(id);
  if (patchTimer !== null) return;
  patchTimer = setTimeout(() => {
    patchTimer = null;
    whenFree(() => void patchNow(), "libraryHealth");
  }, PATCH_EVERY_MS);
};

/** Reads the songs a run wrote again; during a count they wait for its end. */
const patchNow = async (): Promise<void> => {
  if (patchIds.size === 0 || counting !== null) return;
  const ids = [...patchIds];
  patchIds = new Set();
  const from = countState.get();
  try {
    const fresh = await run((store) => store.libraryHealthSongsWithIds(ids));
    // A count or another write landed meanwhile, maybe newer than what was read: read again.
    if (counting !== null || countState.get() !== from) {
      patchSongs(ids);
      return;
    }
    if (from.status !== "ready") return;
    const files = healthPatch(from.files, fresh, ids);
    countState.set({ ...from, files, health: countOf(files, from.rows) });
  } catch (error) {
    stale = true;
    appLog("warn", TAG, `Couldn't count songs a run wrote: ${String(error)}`);
  }
};

const scanning = (): boolean => scanState.get().status === "scanning";

let following = false;

/**
 * Follows the Library from startup: counts after each scan that changed the Library, after
 * downloads, after each Fix Songs run (then says what it looked up or where it stopped), and
 * once now unless a scan is on its way to counting. Other edits leave the count stale until
 * it's opened (or a scan ends).
 */
export const followLibraryHealth = (): void => {
  if (following) return;
  following = true;
  onScanFinished(() => void countWhenFree("scan", scanCountDue));
  onLibraryChange((change) => {
    const fixing = fixSongsRun.get().status === "running" || autoFixing();
    switch (healthAfterChange(change, fixing)) {
      case "count":
        countAfterDownloads();
        break;
      case "patch":
        patchSongs(change.ids ?? []);
        break;
      case "stale":
        stale = true;
        break;
      case "none":
        break;
    }
  });
  onFixSongsRunEnd((end) => void runEnded(end));
  countState.subscribe(recountRepairs);
  onSongLookedUp((path, lost, problems) => {
    repairs.looked(path, lost, problems);
    healthRepairs.set(repairs.now());
  });
  marks.onPulled(marksPulled);
  if (!scanning()) void countWhenFree("startup", countDue);
  // The Playlists section keeps its own count, after playlist changes (#2482).
  followPlaylistHealth();
};

/**
 * Marks from another phone (a Leave as Is or an Undo there): the count in memory is redone with
 * them, off the tap path, reading its lists' rows again (a pulled mark can move a duplicate's
 * song to Left as Is). A count under way counts again once done.
 */
const marksPulled = (): void => {
  if (counting !== null) {
    countAgain = true;
    return;
  }
  if (countState.get().status !== "ready") return;
  whenFree(() => void countPulledMarks(), "libraryHealth");
};

const countPulledMarks = async (): Promise<void> => {
  const from = countState.get();
  if (counting !== null) countAgain = true;
  if (counting !== null || from.status !== "ready") return;
  try {
    const next = await countRows(from.files);
    if (countState.get() === from) countState.set(next);
    else marksPulled();
  } catch (error) {
    stale = true;
    appLog("warn", TAG, `Couldn't count pulled marks: ${String(error)}`);
  }
};

/** An instrumental has no lyrics to find: it is left as is for them, as the owner can do. */
const leaveInstrumentals = (): void => {
  const state = countState.get();
  if (state.status !== "ready") return;
  const paths = takeInstrumentals();
  if (paths.size === 0) return;
  const files = state.files.filter((file) => paths.has(file.path));
  if (!marks.set(markHealth(marks.get(), "lyrics", files)))
    appLog("warn", TAG, "Couldn't leave instrumentals as they are: too many songs left as is");
};

/** The files of [problems] in [health], or those left as they are, as the repairs know them. */
const repairPaths = (
  health: LibraryHealth,
  problems: readonly HealthProblem[],
  which: "ids" | "left" = "ids",
) =>
  Object.fromEntries(
    problems.map((problem) => [
      problem,
      healthFiles(health.counts[problem][which]).map((file) => file.path),
    ]),
  );

/** The count changed: the labels of repairs already settled follow it. */
const recountRepairs = (): void => {
  const state = countState.get();
  const settled = ONLINE_PROBLEMS.filter((problem) => repairs.now()[problem]?.left != null);
  if (state.status !== "ready" || settled.length === 0) return;
  repairs.recount(repairPaths(state.health, settled), repairPaths(state.health, settled, "left"));
  healthRepairs.set(repairs.now());
};

/** The ids of the files at [paths], by problem. */
const idsAt = (files: readonly HealthFile[], paths: RepairSongs) =>
  Object.fromEntries(
    Object.entries(paths).map(([problem, at]) => {
      const wanted = new Set(at);
      return [problem, files.filter((file) => wanted.has(file.path)).map((file) => file.id)];
    }),
  );

const runEnded = async (end: HealthRunEnd): Promise<void> => {
  // Taken now: a Fix tapped during the count sends its own songs to another run.
  const { sent } = healthView.get().run;
  healthView.update((view) => ({ ...view, run: { ...view.run, sent: {} } }));
  const lost = repairs.end(end);
  healthRepairs.set(repairs.now());
  leaveInstrumentals();
  await countWhenFree("Fix Songs run");
  const state = countState.get();
  if (state.status !== "ready") return;
  repairs.settle(
    repairPaths(state.health, ONLINE_PROBLEMS),
    repairPaths(state.health, ONLINE_PROBLEMS, "left"),
  );
  healthRepairs.set(repairs.now());
  healthView.update((view) => ({
    ...view,
    run: healthRunEnded({ ...view.run, sent }, state.health, end, {
      failed: idsAt(state.files, lost),
      since: view.run.sent,
    }),
  }));
};

/**
 * The background search found originals: a Library music video among them now counts in Music
 * Videos. Before the first count, that count reads them anyway.
 */
export const originalsFound = (): void => {
  if (counted) void countWhenFree("originals");
};

/**
 * The page or Settings › Library's row opens: counts again, off the tap path, only when
 * nothing is in memory yet or something changed the Library since. While a scan runs, its end
 * counts.
 */
export const ensureLibraryHealth = (): void => {
  followLibraryHealth();
  if (countDue()) void countWhenFree("open", countDue);
};

/** The current count's files with [ids], in the count's order. */
const healthFiles = (ids: readonly number[]): HealthFile[] => {
  const state = countState.get();
  if (state.status !== "ready") return [];
  const wanted = new Set(ids);
  return state.files.filter((file) => wanted.has(file.id));
};

/**
 * Keeps [next] marks and counts again from the files in memory: the lists' rows already hold
 * every song a mark moves between a problem and Left as Is (`rowIds`), so nothing is read.
 * Marks the Wave account can't keep change nothing, and the toast says so.
 */
const setMarks = (next: ReadonlySet<string>): void => {
  if (!marks.set(next)) {
    void showToast(currentLocalisation().strings.libraryHealth.marksFull);
    return;
  }
  const state = countState.get();
  if (state.status === "ready")
    countState.set({ ...state, health: countOf(state.files, state.rows) });
};

/** Leave as is: [ids] stop counting for [problem], their files untouched. */
export const leaveAsIs = (problem: HealthProblem, ids: readonly number[]): void =>
  setMarks(markHealth(marks.get(), problem, healthFiles(ids)));

/** Undo: every problem [id] was left as is for counts again. */
export const undoLeaveAsIs = (id: number): void => {
  const [file] = healthFiles([id]);
  if (file !== undefined) setMarks(unmarkHealth(marks.get(), file));
};

/**
 * Fix: one Fix Songs run on [problems]' songs (joining a run going on, as Fix Song does). The
 * page follows it; when it ends, the count is redone and the rows say what was looked up.
 */
export const fixFromHealth = (problems: readonly HealthProblem[]): void => {
  // A cancelled run takes no more songs, and its end would take these for its own.
  const ending = cancelledRunEnding();
  if (ending !== null) {
    void ending.then(() => fixFromHealth(problems));
    return;
  }
  const state = countState.get();
  if (state.status !== "ready") return;
  const started = healthFixStarted(healthView.get().run, state.health, problems);
  healthView.update((view) => ({ ...view, run: started.state }));
  const replace = new Set(problems.includes("genre") ? state.health.counts.genre.ids : []);
  const songs = healthFiles(started.ids).map((file) =>
    replace.has(file.id) ? file : { ...file, genreReplacement: undefined },
  );
  repairs.send(
    repairPaths(
      state.health,
      problems.filter((problem) => ONLINE_PROBLEMS.includes(problem)),
    ),
    songs.filter((song) => song.genreReplacement).map((song) => song.path),
  );
  healthRepairs.set(repairs.now());
  void fixSongs(songs, "health");
};

/** A duplicate copy as its row shows it. */
export interface HealthCopy extends DuplicateCopy {
  readonly playlistNames: readonly string[];
}

/** A duplicate group as its rows show it. */
export interface HealthDuplicate {
  readonly thumbPath: string | null;
  readonly title: string;
  readonly artist: string;
  readonly album: string;
  readonly choice: DuplicateChoice<HealthCopy>;
}

/** Each duplicate group's copies with their plays, star and playlists, and the copy that stays. */
export const duplicateChoices = (
  state: HealthCountState,
  kept: ReadonlyMap<number, number>,
): HealthDuplicate[] => {
  if (state.status !== "ready") return [];
  const { health, rows } = state;
  const files = new Map(
    healthFiles(health.duplicates.flatMap((group) => group.ids)).map((file) => [file.id, file]),
  );
  return health.duplicates.flatMap((group) => {
    const copies = group.ids.flatMap((id): HealthCopy[] => {
      const file = files.get(id);
      return file === undefined ? [] : [healthCopy(file, rows.copies.get(id))];
    });
    const first = files.get(group.ids[0] ?? -1);
    if (copies.length < 2 || first === undefined) return [];
    return [
      {
        thumbPath:
          copies.map((copy) => files.get(copy.id)?.thumbPath).find((path) => path != null) ?? null,
        title: first.title,
        artist: first.artist,
        album: first.album,
        choice: bestCopy(copies, kept.get(duplicateGroupKey(group.ids))),
      },
    ];
  });
};

/** A tap on Goes: that copy stays in its group ([group], `duplicateGroupKey`) instead. */
export const keepCopy = (group: number, id: number): void =>
  healthView.update((view) =>
    view.resolvingDuplicates ? view : { ...view, kept: new Map(view.kept).set(group, id) },
  );

/** The Fix Songs run's progress, for the page's header line. */
export { fixSongsRun };

/**
 * Asks Android to move [paths] to its trash, with the system's own confirmation
 * (`WaveNative.trashFiles`, `MediaStore.createTrashRequest`). The canvas answers it here for its
 * scenarios, since the browser has no Android to ask.
 */
export const trashRequest = {
  ask: async (paths: readonly string[]): Promise<TrashAnswer> => {
    try {
      // An APK from before the trash request, or the canvas, has no answer: nothing is trashed.
      return (await WaveNative.trashFiles(paths)) ?? "failed";
    } catch (error) {
      appLog("warn", TAG, `Couldn't ask Android to trash duplicates: ${String(error)}`);
      return "failed";
    }
  },
};

/**
 * Resolves [choices]: each copy that goes hands its plays, star and playlists to the copy that
 * stays (Core's `DuplicateMerge`, in the database), then Android is asked to trash the files.
 * Allowed, the copies leave the Library as deleted songs do; denied, or Android busy with
 * another request, the merge is undone and nothing goes. A group the Library changed since the
 * page read it is left out (counted again). Says how it went in a toast (Core's
 * `duplicatesResolved`). One at a time: asked again while one is under way, it does nothing.
 */
export const resolveDuplicates = async (
  choices: readonly DuplicateChoice<HealthCopy>[],
): Promise<void> => {
  if (healthView.get().resolvingDuplicates || choices.length === 0) return;
  healthView.update((view) => ({ ...view, resolvingDuplicates: true }));
  try {
    await resolve(choices);
  } finally {
    healthView.update((view) => ({ ...view, resolvingDuplicates: false }));
  }
};

/** The index changed under a count that may have read it before: that count goes again. */
const indexWritten = (): void => {
  if (counting !== null) countAgain = true;
};

/**
 * The trashed files ([what]: duplicates or music videos) leave the count, then the Library as a
 * scan would take them out, since they're in Android's trash.
 */
const leaveTrashed = async (ids: readonly number[], what: string): Promise<void> => {
  const gone = new Set(ids);
  const state = countState.get();
  if (state.status === "ready") {
    const files = state.files.filter((file) => !gone.has(file.id));
    countState.set({ ...state, files, health: countOf(files, state.rows) });
  }
  await appRuntime
    .runPromise(leaveLibrary(ids))
    .then(indexWritten, (error: unknown) =>
      appLog("warn", TAG, `Couldn't take trashed ${what} out of the Library: ${String(error)}`),
    );
};

const resolve = async (choices: readonly DuplicateChoice<HealthCopy>[]): Promise<void> => {
  const { language } = currentLocalisation();
  let merged: DuplicateGroupsMerged;
  try {
    merged = await run((store) => store.mergeDuplicateGroups(choices));
  } catch (error) {
    appLog("warn", TAG, `Couldn't merge duplicates: ${String(error)}`);
    void showToast(duplicatesResolved([], "failed", language).toast);
    return;
  }
  indexWritten();
  const kept = merged.merged.flatMap((index) => choices[index] ?? []);
  const answer = kept.length === 0 ? "failed" : await trashRequest.ask(duplicatesToTrash(kept));
  const outcome = duplicatesResolved(kept, answer, language);
  if (outcome.undo)
    // One transaction: all of it is put back or none. Failed, both files stay with the history
    // on the copy that would have stayed; the count is redone so the page shows where it is.
    await run((store) => store.undoDuplicateMerges(merged.moved)).then(
      indexWritten,
      (error: unknown) => {
        appLog("error", TAG, `Couldn't undo the merge of duplicates: ${String(error)}`);
        void countWhenFree("duplicates");
      },
    );
  if (outcome.leave.length > 0) await leaveTrashed(outcome.leave, "duplicates");
  if (kept.length < choices.length) void countWhenFree("duplicates");
  void showToast(outcome.toast);
};

// ---------------------------------------------------------------------------
// Music Videos: Swap for the Original

/** Swap for the Original going on (Core's `VideoSwapRun`), or null; the canvas sets it. */
export const videoSwapRun = makeExternalStore<VideoSwapRun | null>(null);

export const useVideoSwapRun = (): VideoSwapRun | null =>
  useSyncExternalStore(videoSwapRun.subscribe, videoSwapRun.get);

/** Cancel: the video being swapped finishes, the ones queued after it stay as they are. */
export const cancelVideoSwap = (): void =>
  videoSwapRun.update((swap) => (swap === null ? null : videoSwapCancelled(swap)));

/** The count's music videos with [ids], each with the original it swaps for, in the count's order. */
const swapVideos = (ids: readonly number[]): SwapVideo[] => {
  const state = countState.get();
  if (state.status !== "ready") return [];
  const wanted = new Set(ids);
  return [...state.videos.values()].flatMap(({ file, original }) =>
    wanted.has(file.id) ? [{ id: file.id, path: file.path, original }] : [],
  );
};

/**
 * Downloads an original straight from YouTube Music's audio track and waits for it to land in
 * the Library: its path, or null. The canvas answers it here, since the browser downloads nothing.
 */
export const originalDownload = {
  fetch: (original: YtAlbumSong): Promise<string | null> => downloadYtSongAndWait(original),
};

/** A Track as the move of a video's history to its original reads it (Core's `duplicateMerge`). */
const swapCopy = (id: number, path: string, detail: CopyDetail | undefined): DuplicateCopy => ({
  id,
  path,
  bitrateKbps: null,
  sizeBytes: 0,
  plays: detail?.plays ?? 0,
  favorite: detail?.favorite ?? false,
  playlists: detail?.playlists.map((p) => p.id) ?? [],
});

/** The video's plays, star and playlist entries move to [original] (v1 Duplicates' merge). */
const moveToOriginal = async (
  video: SwapVideo,
  original: LandedOriginal,
): Promise<readonly MovedHistory[] | null> => {
  const details = await run((store) => store.duplicateCopyDetails([video.id, original.id]));
  const detail = (id: number) => details.find((d) => d.id === id);
  const keep = swapCopy(original.id, original.path, detail(original.id));
  const drop = swapCopy(video.id, video.path, detail(video.id));
  const merged = await run((store) =>
    store.mergeDuplicateGroups([
      { keep, drop: [{ copy: drop, merge: duplicateMerge(keep, drop) }] },
    ]),
  );
  indexWritten();
  return merged.merged.length === 0 ? null : merged.moved;
};

/** Deletes originals a refused swap downloaded, and takes them out of the Library. */
const discardOriginals = async (originals: readonly LandedOriginal[]): Promise<void> => {
  if (originals.length === 0) return;
  const outcomes = await appRuntime.runPromise(
    deleteFilesOrFailed(
      originals.map((original) => original.path),
      null,
    ),
  );
  const gone = originals.filter((_, i) => outcomes[i] === "deleted").map((original) => original.id);
  if (gone.length < originals.length)
    appLog("warn", TAG, `Couldn't delete ${originals.length - gone.length} downloaded originals`);
  if (gone.length > 0) await appRuntime.runPromise(leaveLibrary(gone)).then(indexWritten);
};

/**
 * Swap for the Original on [ids] (docs/spec.md, Library Health › Music Videos): each original
 * downloads straight from YouTube Music's audio track, the video's plays, star and playlist entries move
 * to it (`DuplicateMerge`), then Android is asked to trash the videos (#2432's request). Denied,
 * everything is undone as v1's Duplicates are: the originals just downloaded are deleted and
 * the history moves back. Says how it went in a toast. One run at a time.
 */
export const swapForOriginal = async (ids: readonly number[]): Promise<void> => {
  if (videoSwapRun.get() !== null) return;
  const videos = swapVideos(ids);
  if (videos.length === 0) return;
  // The Tracks the Library held before the downloads, files and missing songs: an original
  // that fills a missing song in is the same Track, not a fresh one a refusal deletes.
  // Read before the first download starts, without holding the run's start.
  const state = countState.get();
  const files = state.status === "ready" ? state.files.map((file) => file.id) : [];
  const before = run((store) => store.missingSongs())
    .catch((): readonly { readonly id: number }[] => [])
    .then((missing) => new Set([...files, ...missing.map((song) => song.id)]));
  const outcome = await runVideoSwap<MovedHistory>(videos, {
    progress: { get: videoSwapRun.get, set: videoSwapRun.set },
    download: async (video) => {
      const held = await before;
      const path = await originalDownload.fetch(video.original);
      if (path === null) return null;
      const id = await run((store) => store.lyricsTrackIdAtPath(path));
      return id === null ? null : { id, path, fresh: !held.has(id) };
    },
    merge: (video, original) =>
      moveToOriginal(video, original).catch((error: unknown) => {
        appLog("warn", TAG, `Couldn't move a music video's history: ${String(error)}`);
        return null;
      }),
    trash: (paths) => trashRequest.ask(paths),
    undo: (moved) =>
      run((store) => store.undoDuplicateMerges(moved)).then(indexWritten, (error: unknown) => {
        appLog("error", TAG, `Couldn't undo a music video's swap: ${String(error)}`);
        throw error;
      }),
    discard: (originals) =>
      discardOriginals(originals).catch((error: unknown) =>
        appLog("warn", TAG, `Couldn't delete downloaded originals: ${String(error)}`),
      ),
    leave: (trashed) => leaveTrashed(trashed, "music videos"),
    language: () => currentLocalisation().language,
  });
  void countWhenFree("videos");
  void showToast(outcome.toast);
};
