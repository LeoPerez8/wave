import {
  APP_LOG_LIMITS,
  appBuildName,
  describeLogArgs,
  formatLogEntry,
  logFileName,
  logHeader,
  trimLog,
  type LogDevice,
  type LogEntry,
  type LogLevel,
} from "@wave/core";
import { AppState } from "react-native";

import { interactionPlace, interactionSurface } from "@/lib/interactionCounts";
import { WaveAppLog } from "@/native/waveAppLog";

import { connectCoverLoadLog } from "./coverLoadLog";
import { createLogBatches } from "./logBatches";
import { connectLibraryReadLog } from "./slowLibraryReads";
import { countRead, speedLineAllowed } from "./speedCounts";
import { SPEED_LOG } from "./speedLogMode";

/**
 * Wave's app log (docs/spec.md, "App log"): unhandled errors and rejections, the
 * errors React reports, and every `console.warn` / `console.error`, in a file in
 * Wave's private storage that Settings › Version History › Export Logs shares. Core's
 * `appLog.ts` decides what a line looks like, what's redacted and what goes when
 * the log is full; this module only collects entries and hands them to the file.
 *
 * Entries wait in memory and are written together a moment later, off the JS
 * thread (the native module's background queue), so logging costs a render or a
 * scroll no more than an array push. They also wait for the finger, and what it set moving, to
 * rest (#3390). A fatal error is written at once instead, before the process goes.
 */

/**
 * What CI built, such as `PR #438 @ 90970e3` (docs/spec.md, "Build and CI"): Expo inlines it
 * into the bundle, so a repacked APK carries the label of the run that repacked it. Unset in a
 * local or debug build.
 */
const BUILD_LABEL = process.env.EXPO_PUBLIC_WAVE_BUILD_LABEL;

/** The phone and the Wave build, with this bundle's build label. */
const logDevice = (log: NonNullable<typeof WaveAppLog>): LogDevice => ({
  ...log.device(),
  buildLabel: BUILD_LABEL,
});

/** Same bundle/native build identity as the log's started line, including JS-only repacks. */
export const timingBuild = (): { version: string; commit: string } => {
  const device = WaveAppLog === null ? null : logDevice(WaveAppLog);
  const label = device?.buildLabel ?? "";
  return {
    version: device?.appVersion ?? "unknown",
    commit:
      label.match(/@\s*([a-f0-9]{7,40})/i)?.[1] ?? process.env.EXPO_PUBLIC_WAVE_COMMIT ?? "unknown",
  };
};

/** Over the log's limit by less than this, it's trimmed when Wave leaves the screen, not on it. */
const TRIM_SLACK_BYTES = 512 * 1024;

// console's own functions, before the log wraps them: the log's own failures go
// there, never back into the log.
const consoleWarn = console.warn.bind(console);
const consoleError = console.error.bind(console);

const flushListeners = new Set<() => void>();

/** Collectors hand over their waiting lines before export, backgrounding or a fatal flush. */
const onAppLogFlush = (collect: () => void): (() => void) => {
  flushListeners.add(collect);
  return () => {
    flushListeners.delete(collect);
  };
};

let pending: LogEntry[] = [];
let writing: Promise<void> = Promise.resolve();
/** The file's size after the last write, which says whether it's due a trim. */
let fileBytes = 0;

let inUse: () => boolean = () => false;
let moving: () => boolean = () => false;
/**
 * Entries wait while [busy], a touch, a transition or the quiet after one, and however long that
 * lasts while [inMotion], a finger down or a transition running (`backgroundWork.ts`).
 */
export const holdAppLogWhile = (busy: () => boolean, inMotion: () => boolean): void => {
  inUse = busy;
  moving = inMotion;
};

const takePending = (collect = false): string | null => {
  if (collect) for (const listener of flushListeners) listener();
  batches.taken();
  if (pending.length === 0) return null;
  const entries = pending;
  pending = [];
  return entries.map(formatLogEntry).join("");
};

const writePending = async (collect: boolean): Promise<void> => {
  const text = takePending(collect);
  if (WaveAppLog === null) return;
  if (text !== null) fileBytes = await WaveAppLog.append(text);
  // A trim reads the whole file into JS, so it waits for Wave to leave the screen (#3390).
  const slack = collect || SPEED_LOG === "today" ? 0 : TRIM_SLACK_BYTES;
  if (fileBytes <= APP_LOG_LIMITS.maxBytes + slack) return;
  const { droppedBytes } = trimLog(await WaveAppLog.read(), APP_LOG_LIMITS, fileBytes);
  fileBytes -= droppedBytes;
  if (droppedBytes > 0) await WaveAppLog.dropHead(droppedBytes);
};

/** Writes the waiting entries; one write at a time, so a trim never races another. */
export const flushAppLog = (collect = false): Promise<void> => {
  writing = writing
    .then(() => writePending(collect))
    .catch((error: unknown) => consoleWarn("[wave] Couldn't write the app log", error));
  return writing;
};

/** Writes the waiting entries at once, on the JS thread: for an error that may end the process. */
export const flushAppLogNow = (): void => {
  const text = takePending(true);
  if (text === null || WaveAppLog === null) return;
  try {
    WaveAppLog.appendNow(text);
  } catch (error) {
    consoleError("[wave] Couldn't write the app log", error);
  }
};

const batches = createLogBatches({
  write: () => void flushAppLog(),
  inUse: () => SPEED_LOG !== "today" && inUse(),
  moving: () => SPEED_LOG !== "today" && moving(),
  now: () => performance.now(),
  later: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
});

/** Notes something in the log; it's written with the next batch. */
export const appLog = (level: LogLevel, tag: string, message: string): void => {
  pending.push({ at: Date.now(), level, tag, message });
  batches.added(pending.length);
};

/**
 * Notes a speed line of [kind] if the minute's budget has room, else counts it as dropped
 * (#3390). With no [kind] it always goes: a summary, or a tap that was lost.
 */
export const speedLine = (level: LogLevel, line: string, kind?: string): void => {
  if (SPEED_LOG !== "off" && (kind === undefined || speedLineAllowed(kind)))
    appLog(level, "WaveTiming", line);
};

/** The header an export or an upload starts with: the phone and this build, at [now]. */
export const appLogHeader = (now: number): string | null =>
  WaveAppLog === null ? null : logHeader(logDevice(WaveAppLog), now);

/** Both destinations flush pending entries and use Core's same header and file name. */
const copyAppLog = async (destination: "share" | "saveToDownloads"): Promise<void> => {
  if (WaveAppLog === null) throw new Error("This build of Wave has no app log");
  await flushAppLog(true);
  const now = Date.now();
  const build = logDevice(WaveAppLog);
  await WaveAppLog[destination](logHeader(build, now), logFileName(build.appVersion, now));
};

/** Writes what's waiting, then opens the share sheet with the log and its header. */
export const exportAppLog = (): Promise<void> => copyAppLog("share");

/** Writes what's waiting, then saves the same export to Downloads/Wave. */
export const saveAppLog = (): Promise<void> => copyAppLog("saveToDownloads");

let screen = "/";

/** The existing route observer's last screen, read without subscribing or rendering. */
const currentLogScreen = (): string => screen;

onAppLogFlush(
  connectLibraryReadLog({
    route: currentLogScreen,
    write: (line) => speedLine("info", line, "library read"),
    ...(SPEED_LOG === "today"
      ? {}
      : { count: (read) => countRead(read.operation, interactionPlace(), read.durationMs) }),
  }),
);

onAppLogFlush(
  connectCoverLoadLog({
    // The Queue's rows are Now Playing's, not the page's under it.
    route: () => interactionSurface() ?? currentLogScreen(),
    write: (line) => speedLine("info", line),
  }),
);

/**
 * Tells native code the route showing, so a freeze of the main or JS thread
 * says what was on screen (modules/wave-native, `log/NativeLog.kt`).
 */
export const noteScreen = (path: string): void => {
  screen = path;
  try {
    WaveAppLog?.setScreen(path);
  } catch {
    // An older build without it: freezes are logged without the screen.
  }
};

/** An error React reported (`isComponentError`): an uncaught one ends the process. */
const isComponentError = (value: unknown): boolean =>
  value instanceof Error && (value as { isComponentError?: unknown }).isComponentError === true;

/** Set while the log reports something itself, so the console calls it makes aren't logged twice. */
let reporting = false;

const reportQuietly = (report: () => void): void => {
  reporting = true;
  try {
    report();
  } finally {
    reporting = false;
  }
};

const captureConsole = (level: "warn" | "error", write: (...args: unknown[]) => void) =>
  function logged(...args: unknown[]): void {
    write(...args);
    if (reporting) return;
    reportQuietly(() => {
      const fromReact = args.some(isComponentError);
      appLog(level, fromReact ? "react" : "console", describeLogArgs(args));
      if (fromReact) flushAppLogNow();
    });
  };

interface ErrorUtilsGlobal {
  getGlobalHandler(): (error: unknown, isFatal?: boolean) => void;
  setGlobalHandler(handler: (error: unknown, isFatal?: boolean) => void): void;
}

interface HermesInternalGlobal {
  enablePromiseRejectionTracker?(options: {
    allRejections: boolean;
    onUnhandled: (id: number, rejection: unknown) => void;
    onHandled: (id: number) => void;
  }): void;
  getInstrumentedStats?(): { js_heapSize?: number };
}

const globals = globalThis as typeof globalThis & {
  ErrorUtils?: ErrorUtilsGlobal;
  HermesInternal?: HermesInternalGlobal;
};

/** Unhandled errors go in the log with their stack, then on to React Native's handler. */
const captureUncaughtErrors = (): void => {
  const errorUtils = globals.ErrorUtils;
  if (errorUtils === undefined) return;
  const previous = errorUtils.getGlobalHandler();
  errorUtils.setGlobalHandler((error, isFatal) => {
    reportQuietly(() => {
      appLog(isFatal === true ? "fatal" : "error", "uncaught", describeLogArgs([error]));
      flushAppLogNow();
      // React Native's handler logs the error to the console itself: it's in the log already.
      previous(error, isFatal);
    });
  });
};

/**
 * Promise rejections nothing handled go in the log with their stack. React Native
 * tracks them only in development (as warnings); this tracks them in every build.
 */
const captureUnhandledRejections = (): void => {
  globals.HermesInternal?.enablePromiseRejectionTracker?.({
    allRejections: true,
    onUnhandled: (_id, rejection) => {
      reportQuietly(() => {
        appLog(
          "error",
          "rejection",
          `Unhandled promise rejection: ${describeLogArgs([rejection])}`,
        );
        if (__DEV__) consoleWarn("Possible unhandled promise rejection:", rejection);
      });
    },
    onHandled: () => {},
  });
};

/**
 * Native code's memory lines (`log/JsHeap.kt`, `log/MemoryWarnings.kt`): it asks for the Hermes
 * heap, which only JS can read, and at Android's memory warnings the waiting entries are written
 * at once instead of after the two-second wait, so the lines before a kill reach the file.
 */
const answerMemoryEvents = (log: NonNullable<typeof WaveAppLog>): void => {
  log.addListener("hermesHeapWanted", () => {
    const heap = globals.HermesInternal?.getInstrumentedStats?.().js_heapSize;
    if (typeof heap === "number") log.reportHermesHeap?.(heap);
  });
  log.addListener("memoryWarning", () => {
    void flushAppLog(true);
  });
};

let installed = false;

/**
 * Starts the log: wraps `console.warn` and `console.error`, catches unhandled
 * errors and rejections, and writes what's waiting whenever Wave leaves the
 * screen. Once per JS runtime, first thing (index.ts), so the app and Android
 * Auto's headless start both get it.
 */
export const installAppLog = (): void => {
  if (installed || WaveAppLog === null) return;
  installed = true;
  console.warn = captureConsole("warn", consoleWarn);
  console.error = captureConsole("error", consoleError);
  captureUncaughtErrors();
  captureUnhandledRejections();
  answerMemoryEvents(WaveAppLog);
  AppState.addEventListener("change", (state) => {
    if (state !== "active") void flushAppLog(true);
  });
  try {
    appLog("info", "app", `${appBuildName(logDevice(WaveAppLog))} started`);
  } catch {
    appLog("info", "app", "Wave started");
  }
};
