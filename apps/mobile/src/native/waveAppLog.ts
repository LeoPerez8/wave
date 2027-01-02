import type { LogDevice, TimingFrames } from "@wave/core";
import { NativeModule, requireOptionalNativeModule } from "expo";

/**
 * The app log's file (`modules/wave-native`, `log/AppLogFile.kt`): `files/logs/wave.log`,
 * which native code writes to as well. Core's `appLog.ts` decides what goes in it.
 */
type WaveAppLogEvents = {
  /** `motion`: null unless `markTimingFrames` marked the transition's motion (#1536). */
  timingFrames: (
    event: Omit<TimingFrames, "motion"> & {
      id: number;
      measured: boolean;
      motion?: Omit<TimingFrames, "motion"> | null;
    },
  ) => void;
  /**
   * Android drew the first frame after the commit `awaitTimingFirstFrame` named, finishing at
   * [atMs] (performance.now()'s clock), or saw none within 2 s (null) (#1569).
   */
  timingFirstFrame: (event: { id: number; atMs: number | null }) => void;
  /** Native code wants the Hermes heap for a memory line: answer with `reportHermesHeap`. */
  hermesHeapWanted: () => void;
  /** Android warned that memory is short: write the waiting log entries now. */
  memoryWarning: () => void;
};

declare class WaveAppLogModule extends NativeModule<WaveAppLogEvents> {
  /** Appends formatted entries off the JS thread; resolves the log's size in bytes. */
  timingFrameIntervalMs?(): number;
  backgroundTurn?(): Promise<void>;
  startTimingFrames?(id: number, ageMs: number): void;
  /**
   * The transition's motion started at [atMs], a UI frame's time (Choreographer's clock, as
   * Reanimated's frame timestamps): its frames are counted apart from then (#1536). Missing in
   * older builds.
   */
  markTimingFrames?(id: number, atMs: number): void;
  stopTimingFrames?(id: number): void;
  /**
   * Step [id] committed at [atMs] (performance.now()'s clock): Android's frame timing reports its
   * first frame on screen as `timingFirstFrame` (#1569). With [sinceMs] (when the step began),
   * nothing stamped the commit: it was before [atMs], and native counts from the last mount
   * scheduled since [sinceMs]. Missing in older builds.
   */
  awaitTimingFirstFrame?(id: number, atMs: number, sinceMs?: number): void;
  /**
   * The UI thread made step [id]'s switch at [atMs], a worklet's frame time: Android's frame
   * timing reports the first frame begun at or after it as `timingFirstFrame` (#1600). Missing in
   * older builds.
   */
  awaitTimingUiFrame?(id: number, atMs: number): void;
  takeTimingHitches?(): number[];
  /** Times the frames of every list that moves from now on (#2874). Missing in older builds. */
  watchScrollRuns?(): void;
  /** The scrolled runs since the last call, as Core's `scrollTimings` reads them. */
  takeScrollRuns?(): Float64Array | readonly number[];
  /**
   * How many ms of [fromMs]..[toMs] (performance.now()'s clock) Wave's process was suspended or off
   * screen, by the freeze watchdog's own thread (#2735). Missing in older builds.
   */
  pausedMs?(fromMs: number, toMs: number): number;
  append(text: string): Promise<number>;
  /** Appends at once, on the JS thread, for a fatal error; returns the log's size in bytes. */
  appendNow(text: string): number;
  read(): Promise<string>;
  /**
   * Gzips [body] (Core's `nextLogUpload`) and sends it with the Wave account's session
   * (`POST /v1/logs`), off the JS thread; resolves the service's status. Rejects with the
   * account's `ERR_WAVE_*` code offline, signed out or when the session ended. Missing in older
   * builds.
   */
  upload?(body: string): Promise<number>;
  /** Drops the oldest `bytes` bytes of the log (Core's `trimLog`). */
  dropHead(bytes: number): Promise<void>;
  /** The phone and Wave build, for the exported file's header. */
  device(): LogDevice;
  /** Writes `header` and the log to a `.txt` named `fileName` and opens the share sheet with it. */
  share(header: string, fileName: string): Promise<void>;
  /** Writes the same export to a new file in Downloads/Wave, without a storage prompt. */
  saveToDownloads(header: string, fileName: string): Promise<void>;
  /** The route showing, which a freeze's entry names (`log/NativeLog.kt`). */
  setScreen(path: string): void;
  /** Answers `hermesHeapWanted` with the Hermes heap in bytes (`log/JsHeap.kt`). Missing in older builds. */
  reportHermesHeap?(bytes: number): void;
  /** Throws an uncaught Kotlin exception on the main thread: Version History's debug trigger. */
  crash(): void;
}

/**
 * Null in a build without it. The log starts before anything else (index.ts), so a
 * missing module must leave Wave running, only without a log.
 */
export const WaveAppLog = requireOptionalNativeModule<WaveAppLogModule>("WaveAppLog");
