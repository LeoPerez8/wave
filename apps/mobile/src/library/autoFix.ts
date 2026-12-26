/**
 * What Wave fixes in the Library on its own (docs/spec/automatic-fixes.md): while the phone
 * charges on an unmetered network, small batches (`autoFixRun.ts`) fill what songs lack,
 * then replace outdated genres (`genreUpdates.ts`), with no notification, one at a time (`autoFixTurns.ts`). They run while Wave does, and with it closed
 * under an Android job (`AutoFixJobs`), which holds this same JS runtime so timers keep going.
 * Each batch that tried a song writes one app log line. How many songs it fixed in the last seven
 * days is kept in memory for Library Health.
 */
import {
  AUTO_FIX_WEEK_MS,
  autoFixBlock,
  autoFixLine,
  fillingOnly,
  nextAutoFixMs,
  type AutoFixBlock,
  type AutoFixEnd,
  type SongTagOutcome,
} from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import * as Effect from "effect/Effect";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { freeTurnAlone, whenFree } from "@/lib/backgroundWork";
import { appLog } from "@/log/appLog";
import { WaveNative, connectivityNow } from "@/native/waveNative";
import {
  lyricsAndGenreLookupsEnabled,
  onLyricsAndGenreLookupsChange,
} from "@/settings/lyricsAndGenre";

import { runAutoFix, type SongFix } from "./autoFixRun";
import { createAutoFixTurns } from "./autoFixTurns";
import { countFixedFile, endAutoFixWith, fixedFiles, fixSongsRun } from "./findLyricsAndGenre";
import { replaceGenre, startGenreUpdates } from "./genreUpdates";
import { healthMarks } from "./healthMarks";
import { onLibraryChange } from "./libraryChanges";
import { LibraryStore } from "./LibraryStore";
import { fixSongAlone, type TaggableSong } from "./lyricsAndGenre";
import { appRuntime } from "./runtime";

const TAG = "LibraryHealth";

const store = <A>(
  use: (library: LibraryStore["Service"]) => Effect.Effect<A, unknown>,
): Promise<A> =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use(use));

/** How many songs Wave fixed on its own in the last seven days; the canvas sets it. */
export const autoFixWeek = makeExternalStore(0);

export const useAutoFixWeek = (): number =>
  useSyncExternalStore(autoFixWeek.subscribe, autoFixWeek.get);

/** Songs leave the week as time passes: a count older than this is made again. */
const WEEK_KEPT_MS = 60 * 60_000;
/** When the week was last counted; null once a song or the Library changed since. */
let weekCountedAt: number | null = null;

const countWeek = (): void => {
  const now = Date.now();
  weekCountedAt = now;
  store((library) => library.autoFixedSince(now - AUTO_FIX_WEEK_MS)).then(
    autoFixWeek.set,
    (error: unknown) => {
      weekCountedAt = null;
      appLog("warn", TAG, `Couldn't count the week's fixes: ${String(error)}`);
    },
  );
};

const countWeekWhenFree = (): void => {
  whenFree(countWeek, "autoFixWeek");
};

/** Library Health opens: the week is counted again, off the tap path, if it may have changed. */
export const ensureAutoFixWeek = (): void => {
  if (weekCountedAt === null || Date.now() - weekCountedAt >= WEEK_KEPT_MS) countWeekWhenFree();
};

/** Why Wave may not fix songs on its own now. An APK that can't tell it charges never does. */
const blocked = (): AutoFixBlock | null =>
  autoFixBlock({
    fixSongs: fixSongsRun.get().status === "running",
    lookupsOn: lyricsAndGenreLookupsEnabled(),
    charging: WaveNative.charging?.() === true,
    online: connectivityNow().online,
    metered: connectivityNow().metered,
  });

const away = (): boolean => AppState.currentState !== "active";

/** Fixes [song], given up when [signal] aborts: null then, unless it had already written. */
const fixUntil = async (signal: AbortSignal, song: TaggableSong): Promise<SongFix | null> => {
  const written: SongTagOutcome[] = [];
  try {
    return await appRuntime.runPromise(
      fixSongAlone(song, (outcome) => written.push(outcome)).pipe(
        Effect.catchTag("LookupsOff", () => Effect.succeed(null)),
      ),
      { signal },
    );
  } catch (cause) {
    if (!signal.aborted) throw cause;
    const [outcome] = written;
    return outcome === undefined ? null : { outcome, answered: [] };
  }
};

/** One batch, which [signal] ends. */
const batch = async (signal: AbortSignal): Promise<AutoFixEnd> => {
  const done = await runAutoFix({
    blocked: () => blocked() ?? (signal.aborted ? "time" : null),
    songs: (ids) => store((library) => library.autoFixSongs(ids)),
    marks: healthMarks,
    fix: ({ song, problems }) => fixUntil(signal, fillingOnly(song, problems)),
    replace: replaceGenre,
    keep: (lookedUp) => store((library) => library.keepFixAttempts(lookedUp)),
    keepFailed: (failed) => store((library) => library.keepFailedFix(failed)),
    filled: ({ path }) => {
      countFixedFile(path);
      // Android may end Wave at any moment off the screen: the count doesn't wait to be written.
      if (away()) void fixedFiles.flush();
      countWeekWhenFree();
    },
    turn: () => freeTurnAlone("automatic fixes"),
    now: Date.now,
    broke: (cause) => appLog("warn", TAG, `Automatic fixes broke: ${String(cause)}`),
  });
  if (done.filled + done.replaced + done.notFound + done.failed > 0)
    appLog("info", TAG, autoFixLine(done));
  return done.ended;
};

const turns = createAutoFixTurns({
  batch,
  save: fixedFiles.flush,
  jobDone: (nextMs) => WaveNative.autoFixJobDone?.(nextMs),
  away,
});

/** Whether a batch goes on: Library Health reads the songs it writes again as it goes. */
export const autoFixing = turns.going;

/** The first try waits for the launch scan and the first count to be over. */
const FIRST_MS = 60_000;

/** The batches Android's job runs with Wave closed. An older APK has no such job. */
const followJob = (): void => {
  if (!WaveNative.scheduleAutoFix) return;
  WaveNative.addListener("onAutoFixJob", ({ stopped }) => {
    if (stopped) turns.stopJob();
    else void turns.serveJob();
  });
  // The job may have started this runtime, before anything listened.
  if (WaveNative.autoFixJobWaiting?.() === true) void turns.serveJob();
  const schedule = () => WaveNative.scheduleAutoFix?.(lyricsAndGenreLookupsEnabled());
  schedule();
  onLyricsAndGenreLookupsChange(schedule);
};

let started = false;

/** Starts the batches. Once per JS runtime. */
export const startAutoFix = (): void => {
  if (started) return;
  started = true;
  endAutoFixWith(turns.stop);
  onLibraryChange(() => {
    weekCountedAt = null;
  });
  countWeekWhenFree();
  startGenreUpdates();
  followJob();
  const later = (ms: number): void => {
    setTimeout(() => {
      void turns.run().then((ended) => later(nextAutoFixMs(ended, false) ?? FIRST_MS));
    }, ms);
  };
  later(FIRST_MS);
};
