import { currentLocalisation } from "@/localisation/localisation";
import { soundDemand } from "@/dj/soundDemand";
/**
 * Fix Song as the owner starts it: on songs from a menu or the selection bar,
 * or on the whole Library from Settings. Every run goes on in the background
 * (a foreground service, `WaveLibraryLookup`) with progress and Cancel in
 * Settings and in a notification, one at a time: songs started while one runs
 * join it. Each works only on the songs missing something (Core's
 * `songsToFix`) and ends with Core's summary (`tagLookupsToast`) on a toast.
 */
import {
  describeTagLookups,
  FIX_SEARCH_RULES,
  PLAIN_FIX_SEARCH_RULES,
  libraryLookupProgress,
  readLibraryLookupSummary,
  writeLibraryLookupSummary,
  type LibraryLookupSummary,
  songsToFix,
  resumeFixSongs,
  type FixProblem,
  type HealthRunEnd,
  type SongTagOutcome,
  missingProblems,
  problemsLost,
  fillingOnly,
  ONLINE_PROBLEMS,
  tagLookupsToast,
  unreachableServices,
  type TagLookupStop,
} from "@wave/core";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import { Storage } from "expo-sqlite/kv-store";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { askForNotifications } from "@/lib/askForNotifications";
import { makeExternalStore } from "@wave/client/externalStore";
import { persistedSetting } from "@/lib/persistedSetting";
import { appLog } from "@/log/appLog";
import { WaveLibraryLookup } from "@/native/waveLibraryLookup";
import { leaveNowPlayingFor } from "@/nowPlaying/leaveNowPlaying";
import { showToast } from "@/overlay/toast";
import { router } from "@/lib/timingRouter";

import { LibraryStore } from "./LibraryStore";

import { fixEachSong, LookupsOff, type TaggableSong } from "./lyricsAndGenre";
import { appRuntime } from "./runtime";

type Result = { readonly title: string; readonly outcome: SongTagOutcome };

const TAG = "WaveLookup";

/** The files fixed on this device: each path once, however many tags it gained. The canvas fills it. */
export const fixedFiles = persistedSetting<ReadonlySet<string>>({
  key: "health.fixedFiles",
  read: (raw) => {
    try {
      const paths: unknown = JSON.parse(raw ?? "[]");
      if (Array.isArray(paths)) return new Set(paths.filter((p) => typeof p === "string"));
    } catch {
      // Start again if storage was damaged.
    }
    return new Set<string>();
  },
  write: (files) => JSON.stringify([...files]),
  asyncWrite: true,
  persistDelayMs: 1500,
  persistMaxDelayMs: 5000,
});

/** Counts the file at [path] as fixed on this device: a Library Health run, or Wave on its own. */
export const countFixedFile = (path: string): void => {
  const files = fixedFiles.get();
  if (!files.has(path)) fixedFiles.set(new Set(files).add(path));
};

export const useHealthFixedCount = () => fixedFiles.useValue().size;

/**
 * The Fix Songs run going on: its songs in order (a Fix Songs started while
 * it runs adds its own at the end), the files it was given (fixed or
 * skipped), the results so far, how many songs it skipped as having
 * everything, and its Cancel.
 */
interface FixRun {
  readonly healthPaths: Set<string>;
  /** Completed before the last reload. Their results still count towards the summary. */
  readonly previous: readonly string[];
  saving: boolean;
  readonly picked: Promise<void>;
  songs: TaggableSong[];
  /** How many of [songs] it has started on. */
  taken: number;
  /** Files queued a second time, for the genre asked for after they were taken. */
  readonly again: Set<string>;
  readonly given: Set<string>;
  readonly results: Result[];
  skipped: number;
  readonly controller: AbortController;
}

let fixRun: FixRun | null = null;
/** Settles when the last run has ended: a cancelled one winds down before the next starts. */
let runEnded: Promise<void> = Promise.resolve();

/** Ends Wave's own batch of fixes (`autoFix.ts`): a run looks nothing up beside it. */
let endAutoFix: () => Promise<void> = async () => {};
export const endAutoFixWith = (end: () => Promise<void>): void => {
  endAutoFix = end;
};

/** How a run ended: why it stopped early, or what failed it. */
interface RunOutcome {
  readonly stop: TagLookupStop | undefined;
  readonly error: unknown;
}

/** The run's progress, for Settings: idle, or [done] of [total] songs. */
export type FixSongsRunState =
  | { readonly status: "idle" }
  | { readonly status: "running"; readonly done: number; readonly total: number };

/** The run's progress as Settings and Library health show it. */
export const fixSongsRun = makeExternalStore<FixSongsRunState>({ status: "idle" });
const runState = fixSongsRun;

/** The Fix Songs run's progress; re-renders as songs are done. */
export const useFixSongsRun = (): FixSongsRunState =>
  useSyncExternalStore(runState.subscribe, runState.get);

/** Files a Library Health run learned are instrumentals, until the count takes them. */
const instrumentals = new Set<string>();

/** The instrumentals found since last asked. */
export const takeInstrumentals = (): ReadonlySet<string> => {
  const taken = new Set(instrumentals);
  instrumentals.clear();
  return taken;
};

const runEndListeners = new Set<(end: HealthRunEnd) => void>();

/**
 * Calls [listener] as each Fix Songs run ends, wherever it started, with how it ended (Library
 * Health counts again, and says what was looked up or where it stopped). Returns how to stop.
 */
export const onFixSongsRunEnd = (listener: (end: HealthRunEnd) => void): (() => void) => {
  runEndListeners.add(listener);
  return () => {
    runEndListeners.delete(listener);
  };
};

type LookedListener = (
  path: string,
  lost: readonly FixProblem[],
  problems: readonly FixProblem[],
) => void;
const lookedListeners = new Set<LookedListener>();

/**
 * Calls [listener] with each file a run is done with, wherever it was started, the problems it
 * failed at (Core's `problemsLost`) and those it is done with: a genre to replace asked for once
 * the file was taken is done on its own, later.
 */
export const onSongLookedUp = (listener: LookedListener): (() => void) => {
  lookedListeners.add(listener);
  return () => {
    lookedListeners.delete(listener);
  };
};

/** The problems [run] is done with once it has looked up [song]. */
const settledBy = (run: FixRun, song: TaggableSong): readonly FixProblem[] => {
  const all = ONLINE_PROBLEMS as readonly FixProblem[];
  if (!run.again.has(song.path)) return all;
  return all.filter((problem) => (problem === "genre") === !!song.genreReplacement);
};

/** How [outcome] ended, as Library Health reads it. */
const runEnd = (outcome: RunOutcome | null): HealthRunEnd =>
  outcome === null || outcome.error !== undefined
    ? "failed"
    : outcome.stop === undefined
      ? "done"
      : outcome.stop.stopped === "unreachable"
        ? { unreachable: outcome.stop.services ?? [] }
        : "cancelled";

/** Shows how far [run] is in Settings and in the notification. */
const showProgress = (run: FixRun): void => {
  const done = run.results.length;
  const total = run.previous.length + run.songs.length;
  // The old runtime can finish a song or accept another selection while Expo reloads.
  if (run.saving) {
    void writeReloadQueue(run).catch(() =>
      appLog("warn", TAG, "Could not refresh Fix Songs for reload"),
    );
  }
  runState.set({ status: "running", done, total });
  const { title, detail } = libraryLookupProgress(done, total, currentLocalisation().strings);
  WaveLibraryLookup.progress(title, detail, done, total);
};

/** The songs [run] hasn't done yet. */
const left = (run: FixRun): number => run.previous.length + run.songs.length - run.results.length;

/**
 * Keeps what a run looked up of the file at [path], so Wave's own fixes don't look it up again
 * soon. Only Library Health's search is as wide as theirs. What was found but couldn't be written
 * is kept as they keep it: failed, and due again in a day.
 */
const keepAttempts = (
  song: TaggableSong,
  outcome: SongTagOutcome,
  answered: readonly FixProblem[],
  health: boolean,
): void => {
  const { path } = song;
  const unwritten = outcome.kind === "failed" && outcome.reason === "write";
  if (!unwritten && answered.length === 0) return;
  const rules = health ? FIX_SEARCH_RULES : PLAIN_FIX_SEARCH_RULES;
  const at = Date.now();
  appRuntime
    .runPromise(
      Effect.flatMap(LibraryStore, (store) =>
        unwritten
          ? store.keepFailedFix({ path, problems: missingProblems(song), at })
          : store.keepFixAttempts({
              path,
              attempts: answered.map((problem) => ({ problem, at, rules })),
            }),
      ),
    )
    .catch((error: unknown) =>
      appLog("warn", TAG, `Couldn't keep what Fix Songs looked up: ${String(error)}`),
    );
};

/**
 * Runs Fix Song on the songs [run] hasn't done yet, collecting results. Songs
 * joining meanwhile wait for the next pass (`fixAll`).
 */
const pass = async (run: FixRun): Promise<RunOutcome> => {
  const end = run.songs.length;
  let health = false;
  // Read as each is taken: a genre to replace can join a song still waiting.
  const waiting = function* () {
    for (let i = run.results.length - run.previous.length; i < end; i++) {
      const song = run.songs[i]!;
      run.taken = i + 1;
      health = run.healthPaths.has(song.path);
      yield song;
    }
  };
  const exit = await appRuntime.runPromiseExit(
    fixEachSong(
      waiting(),
      (song, outcome, answered) => {
        if (outcome.kind === "updated" && health) countFixedFile(song.path);
        keepAttempts(song, outcome, answered, health);
        if (outcome.kind !== "failed" && outcome.instrumental && health)
          instrumentals.add(song.path);
        run.results.push({ title: song.title, outcome });
        const lost = problemsLost(song, outcome, answered);
        for (const tell of lookedListeners) tell(song.path, lost, settledBy(run, song));
        showProgress(run);
      },
      run.healthPaths,
    ),
    { signal: run.controller.signal },
  );
  if (Exit.isSuccess(exit))
    return {
      stop:
        exit.value === "unreachable"
          ? {
              stopped: "unreachable",
              left: left(run),
              services: unreachableServices(run.results.map((result) => result.outcome)),
            }
          : undefined,
      error: undefined,
    };
  const error = Cause.squash(exit.cause);
  // Cancel, or Settings turning lookups off halfway: the songs left aren't looked up.
  if (Cause.hasInterruptsOnly(exit.cause) || error instanceof LookupsOff)
    return { stop: { stopped: "cancelled", left: left(run) }, error: undefined };
  return { stop: undefined, error };
};

/**
 * Fixes [run]'s songs until all are done or it stops, a pass at a time: each
 * takes the songs that joined during the one before.
 */
const fixAll = async (run: FixRun): Promise<RunOutcome> => {
  while (left(run) > 0) {
    // Cancelled while its songs were picked, or between passes.
    if (run.controller.signal.aborted)
      return { stop: { stopped: "cancelled", left: left(run) }, error: undefined };
    const outcome = await pass(run);
    if (outcome.stop !== undefined || outcome.error !== undefined) return outcome;
  }
  return { stop: undefined, error: undefined };
};

const failedSummary = (error: unknown): LibraryLookupSummary => {
  const message = error instanceof Error ? error.message : String(error);
  const { settings } = currentLocalisation().strings;
  return {
    title: settings.couldntFixSongs,
    message,
    toast: settings.couldntFixSongsToast(message),
  };
};

/**
 * How [run] went, in full and as its toast says it: Core's summary, or what
 * went wrong when the run failed before anything was looked up.
 */
const summarize = (run: FixRun, outcome: RunOutcome): LibraryLookupSummary =>
  outcome.error !== undefined && run.results.length === 0
    ? failedSummary(outcome.error)
    : {
        ...describeTagLookups(
          run.results,
          outcome.stop,
          run.skipped,
          currentLocalisation().strings,
        ),
        toast: tagLookupsToast(
          run.results,
          outcome.stop,
          run.skipped,
          currentLocalisation().strings,
        ),
      };

/**
 * Gives [run] the genre to replace of [songs] it already holds: on the song's own entry while it
 * waits, or on another at the end, for the genre alone. Returns how many it added there.
 */
const joinReplacements = (run: FixRun, songs: readonly TaggableSong[]): number => {
  if (songs.length === 0) return 0;
  const places = new Map(run.songs.map((song, i) => [song.path, i]));
  let added = 0;
  for (const { genreReplacement, ...song } of songs) {
    const place = places.get(song.path) ?? -1;
    const entry = run.songs[place];
    if (entry?.genreReplacement) continue;
    run.healthPaths.add(song.path);
    if (entry !== undefined && place >= run.taken)
      run.songs[place] = { ...entry, genreReplacement };
    else {
      run.songs.push({ ...fillingOnly(song, []), genreReplacement });
      run.again.add(song.path);
      added += 1;
    }
  }
  return added;
};

/**
 * Adds those of [songs] Fix Song can do something for that [run] doesn't hold
 * yet to it, counting the others as skipped; resolves how many it added.
 */
const join = (run: FixRun, songs: readonly TaggableSong[], health = false): number => {
  const { fix, skipped } = songsToFix(songs, run.given);
  const added =
    fix.length +
    joinReplacements(
      run,
      health ? songs.filter((song) => song.genreReplacement && run.given.has(song.path)) : [],
    );
  for (const song of songs) run.given.add(song.path);
  // One push at a time: spreading a whole Library's songs into one call can overflow the stack.
  for (const song of fix) {
    run.songs.push(song);
    if (health) run.healthPaths.add(song.path);
  }
  run.skipped += skipped;
  if (added > 0) showProgress(run);
  return added;
};

/**
 * The run's end summary, kept until the owner has seen it in Wave: a run that
 * ends with Wave in the background (or closed) shows it when Wave is back.
 */
const unseenSummary = persistedSetting<LibraryLookupSummary | null>({
  key: "lyricsAndGenre.unseenLibrarySummary",
  read: readLibraryLookupSummary,
  write: (summary) => (summary === null ? null : writeLibraryLookupSummary(summary)),
});

const reloadKey = "fixSongs.reload.v1";
// A tiny commit flag is independent of the asynchronous queue payload. Cancel can
// revoke it immediately even if Expo tears down JS before the next promise runs.
const resumeKey = "fixSongs.resume.v1";
interface SavedRun {
  healthPaths?: string[];
  replacementPaths?: string[];
  paths: string[];
  results: Result[];
  skipped: number;
}

/** Only write the queue when installing an update, never on each song in a large run. */
export const saveFixSongsForReload = async (): Promise<void> => {
  await restoreFixSongs();
  const run = fixRun;
  if (!run || run.controller.signal.aborted) return;
  await run.picked;
  if (fixRun !== run) return saveFixSongsForReload();
  if (run.controller.signal.aborted) return;
  run.saving = true;
  await writeReloadQueue(run);
  // An addition, result or cancellation during the write supersedes that snapshot.
  let writing;
  do {
    writing = reloadWrite;
    await writing;
  } while (writing !== reloadWrite);
  if (fixRun === run && run.saving) Storage.setItemSync(resumeKey, "1");
};

// Serialize changes so an older save cannot overtake a newer one or a cancellation.
let reloadWrite: Promise<void> = Promise.resolve();
const writeReloadQueue = (run: FixRun): Promise<void> => {
  const saved: SavedRun = {
    healthPaths: [...run.healthPaths],
    replacementPaths: run.songs.filter((song) => song.genreReplacement).map((song) => song.path),
    paths: [...run.previous, ...run.songs.map((song) => song.path)],
    results: run.results,
    skipped: run.skipped,
  };
  const value = JSON.stringify(saved);
  reloadWrite = reloadWrite.catch(() => {}).then(() => Storage.setItem(reloadKey, value));
  return reloadWrite;
};

export const forgetFixSongsReload = (): void => {
  if (!fixRun?.saving) return;
  fixRun.saving = false;
  Storage.removeItemSync(resumeKey);
  reloadWrite = reloadWrite
    .catch(() => {})
    .then(async () => {
      await Storage.removeItem(reloadKey);
    });
  void reloadWrite.catch(() => appLog("warn", TAG, "Could not clear Fix Songs after reload"));
};

const librarySongs = () =>
  appRuntime.runPromise(Effect.flatMap(LibraryStore, (store) => store.listLibraryLookupSongs));

const healthSongs = () =>
  appRuntime.runPromise(Effect.flatMap(LibraryStore, (store) => store.listLibraryHealthSongs));

let restoring: Promise<void> | undefined;
const restoreFixSongs = (): Promise<void> => (restoring ??= readReloadQueue());

const readReloadQueue = async (): Promise<void> => {
  // A native foreground service can outlive the JS runtime that owned it.
  WaveLibraryLookup.end(null, null);
  try {
    if ((await Storage.getItem(resumeKey)) !== "1") return;
    await Storage.removeItem(resumeKey);
    const raw = await Storage.getItem(reloadKey);
    if (raw === null) return;
    await Storage.removeItem(reloadKey);
    const saved: SavedRun = JSON.parse(raw);
    if (
      !Array.isArray(saved.paths) ||
      !Array.isArray(saved.results) ||
      saved.results.length >= saved.paths.length
    )
      return;
    // Only the Library Health read knows the genres to replace.
    const pick = saved.replacementPaths?.length ? healthSongs : librarySongs;
    void startRun("an update", pick, saved);
  } catch {
    appLog("warn", TAG, "Could not restore Fix Songs after an update");
  }
};

// Cancel in the run's notification.
WaveLibraryLookup.addListener("onCancel", () => cancelFixSongs());

/**
 * Starts a run on the songs [pick] resolves, [from] where (for the log), in
 * the background: a foreground service with a progress notification and
 * Cancel keeps it going with Wave in the background and the screen off.
 * Fix Songs started meanwhile join it. Ends with the updated / not found /
 * failed summary and the songs skipped as having everything, in a
 * notification and in Wave (now, or when Wave is next on screen:
 * `followFixSongsSummary`).
 */
const startRun = async (
  from: string,
  pick: () => Promise<readonly TaggableSong[]>,
  saved?: SavedRun,
): Promise<void> => {
  let ended!: () => void;
  runEnded = new Promise((resolve) => {
    ended = resolve;
  });
  let picked!: () => void;
  const run: FixRun = {
    healthPaths: new Set(saved?.healthPaths),
    previous: saved?.paths.slice(0, saved.results.length) ?? [],
    saving: false,
    picked: new Promise((resolve) => {
      picked = resolve;
    }),
    songs: [],
    taken: 0,
    again: new Set(),
    given: new Set(saved?.paths),
    results: saved?.results ?? [],
    skipped: saved?.skipped ?? 0,
    controller: new AbortController(),
  };
  fixRun = run;
  askForNotifications();
  runState.set({ status: "running", done: 0, total: 0 });
  let summary: LibraryLookupSummary;
  let outcome: RunOutcome | null = null;
  try {
    const { title, detail } = libraryLookupProgress(0, 0, currentLocalisation().strings);
    WaveLibraryLookup.start(title, detail);
    await endAutoFix();
    const songs = await pick();
    picked();
    if (saved) {
      // Only the songs whose genre the run was replacing keep the genre offered for them.
      const replacing = new Set(saved.replacementPaths);
      const pending = songs.map((song) =>
        song.genreReplacement && !replacing.has(song.path)
          ? { ...song, genreReplacement: undefined }
          : song,
      );
      const { fix, skipped } = resumeFixSongs(saved.paths, saved.results.length, pending);
      run.songs = fix.concat(run.songs);
      run.skipped += skipped;
      showProgress(run);
      appLog(
        "info",
        TAG,
        `Fix Songs resumed after ${saved.results.length} songs with ${fix.length} left`,
      );
    } else {
      const added = join(run, songs, from === "Library Health");
      appLog("info", TAG, `Fix Songs started on ${added} songs from ${from}`);
    }
    outcome = await fixAll(run);
    summary = summarize(run, outcome);
  } catch (error) {
    summary = failedSummary(error);
  }
  picked();
  runState.set({ status: "idle" });
  const end = runEnd(outcome);
  for (const listener of runEndListeners) listener(end);
  forgetFixSongsReload();
  fixRun = null;
  appLog("info", TAG, `Fix Songs ended: ${summary.toast}`);
  unseenSummary.set(summary);
  WaveLibraryLookup.end(summary.title, summary.message);
  ended();
  await showUnseenFixSongsSummary();
};

/**
 * Fix Song on songs from a long-press menu or the selection bar, in the
 * background: those missing something (Core's `songsToFix`) are looked up
 * one after another, and what they lack is written. With a run going on,
 * they join it. With none missing anything, nothing runs.
 */
export const fixSongs = async (
  songs: readonly TaggableSong[],
  source: "menu" | "health" = "menu",
): Promise<void> => {
  await restoreFixSongs();
  soundDemand.fix(songs);
  if (fixRun !== null && !fixRun.controller.signal.aborted) {
    const added = join(fixRun, songs, source === "health");
    if (added > 0) appLog("info", TAG, `Fix Songs added ${added} songs to the run`);
    return;
  }
  if (songsToFix(songs).fix.length === 0) return;
  // A cancelled run winds down first; one started meanwhile takes these songs.
  await runEnded;
  if (fixRun !== null) return fixSongs(songs, source);
  await startRun(source === "health" ? "Library Health" : "a menu", async () => songs);
};

/**
 * Fix Song on the songs in the Library missing lyrics, a genre, a track
 * number, a year, a checked explicit flag or a cover (Core's `songsToFix`), in the
 * background. Does nothing while a run goes on.
 */
export const startLibraryLookup = async (): Promise<void> => {
  await restoreFixSongs();
  soundDemand.fix();
  if (fixRun !== null) return;
  await startRun("the whole Library", librarySongs);
};

/** Stops the run; songs done so far keep what was written. */
export const cancelFixSongs = (): void => {
  fixRun?.controller.abort();
  forgetFixSongsReload();
};

/** The end of a cancelled run still winding down; null when there is none. */
export const cancelledRunEnding = (): Promise<void> | null =>
  fixRun?.controller.signal.aborted === true ? runEnded : null;

export const readMenuSound = (ids: number[], videos: string[]) =>
  appRuntime
    .runPromise(Effect.flatMap(LibraryStore, (store) => store.missingMenuSound(ids, videos, [])))
    .catch(() => false);

let showingSummary = false;

/**
 * Shows the last run's summary as a toast when the owner hasn't seen it yet
 * and Wave is on screen; once the toast has gone, its notification goes too.
 */
const showUnseenFixSongsSummary = async (): Promise<void> => {
  const summary = unseenSummary.get();
  if (summary === null || showingSummary || AppState.currentState !== "active") return;
  showingSummary = true;
  try {
    // See opens Library health, where what wasn't found is counted and can be left as is.
    await showToast(summary.toast, {
      label: currentLocalisation().strings.libraryHealth.actions.see,
      run: () => leaveNowPlayingFor(() => router.push("/settings/library-health")),
    });
  } finally {
    showingSummary = false;
  }
  // A run that ended while this summary showed shows its own next.
  if (unseenSummary.get() !== summary) return showUnseenFixSongsSummary();
  unseenSummary.set(null);
  WaveLibraryLookup.dismissSummary();
};

let summaryOnReturn: { remove: () => void } | null = null;

/**
 * Shows the summary of a run the owner hasn't seen (it ended with Wave in the
 * background or closed) now, and whenever Wave comes back to the foreground.
 * Safe to call repeatedly.
 */
export const followFixSongsSummary = (): void => {
  void restoreFixSongs();
  void showUnseenFixSongsSummary();
  summaryOnReturn ??= AppState.addEventListener("change", (state) => {
    if (state === "active") void showUnseenFixSongsSummary();
  });
};
