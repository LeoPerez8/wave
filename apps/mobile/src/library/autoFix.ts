/**
 * What Wave fixes in the Library on its own (docs/spec/automatic-fixes.md): while Wave runs and
 * the phone charges on an unmetered network, small batches (`autoFixRun.ts`) fill what songs
 * lack, with no notification. Each batch that tried a song writes one app log line. How many
 * songs it fixed in the last seven days is kept in memory for Library Health.
 */
import {
  AUTO_FIX_WEEK_MS,
  autoFixBlock,
  autoFixLine,
  fillingOnly,
  type AutoFixBlock,
  type AutoFixEnd,
} from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import * as Effect from "effect/Effect";
import { useSyncExternalStore } from "react";

import { freeTurnAlone } from "@/lib/backgroundWork";
import { appLog } from "@/log/appLog";
import { WaveNative, connectivityNow } from "@/native/waveNative";
import { lyricsAndGenreLookupsEnabled } from "@/settings/lyricsAndGenre";

import { runAutoFix } from "./autoFixRun";
import { countFixedFile, fixSongsRun } from "./findLyricsAndGenre";
import { healthMarks } from "./healthMarks";
import { LibraryStore } from "./LibraryStore";
import { fixSongAlone } from "./lyricsAndGenre";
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

/** Counts the week again: the page opens, or a song was fixed. */
export const readAutoFixWeek = (): void => {
  store((library) => library.autoFixedSince(Date.now() - AUTO_FIX_WEEK_MS)).then(
    autoFixWeek.set,
    (error: unknown) => appLog("warn", TAG, `Couldn't count the week's fixes: ${String(error)}`),
  );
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

let running = false;

/** Whether a batch goes on: Library Health reads the songs it writes again as it goes. */
export const autoFixing = (): boolean => running;

/** One batch, unless one goes on already (null); how it ended. */
const runBatch = async (): Promise<AutoFixEnd | null> => {
  if (running) return null;
  running = true;
  try {
    const batch = await runAutoFix({
      blocked,
      songs: (ids) => store((library) => library.autoFixSongs(ids)),
      marks: healthMarks,
      fix: ({ song, problems }) =>
        appRuntime.runPromise(
          fixSongAlone(fillingOnly(song, problems)).pipe(
            Effect.catchTag("LookupsOff", () => Effect.succeed(null)),
          ),
        ),
      keep: (lookedUp) => store((library) => library.keepFixAttempts(lookedUp)),
      filled: ({ path }) => {
        countFixedFile(path);
        readAutoFixWeek();
      },
      turn: () => freeTurnAlone("automatic fixes"),
      now: Date.now,
      broke: (cause) => appLog("warn", TAG, `Automatic fixes broke: ${String(cause)}`),
    });
    if (batch.filled + batch.notFound + batch.failed > 0) appLog("info", TAG, autoFixLine(batch));
    return batch.ended;
  } finally {
    running = false;
  }
};

/** The first try waits for the launch scan and the first count to be over. */
const FIRST_MS = 60_000;
/** Between batches, and between looks at whether the phone charges on Wi-Fi. */
const NEXT_MS = 10 * 60_000;
/** With nothing due, the whole Library isn't read again before this. */
const NOTHING_DUE_MS = 60 * 60_000;

let started = false;

/** Starts the batches. Once per JS runtime. */
export const startAutoFix = (): void => {
  if (started) return;
  started = true;
  readAutoFixWeek();
  const later = (ms: number): void => {
    setTimeout(() => {
      void runBatch().then((ended) => later(ended === "done" ? NOTHING_DUE_MS : NEXT_MS));
    }, ms);
  };
  later(FIRST_MS);
};
