/**
 * Desktop tests only; never imported by the app. The real speed log (its session, block log,
 * counts, budget and batches) on a pretend phone that counts each thing the log asks of it, so a
 * test can hold the log to its budget (#3390).
 */
import { mock } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

/** One frame of the pretend 120 Hz display. */
const FRAME_MS = 8;

interface Phone {
  /** Calls into native code by name, frame callbacks asked for, and what was appended. */
  native: Record<string, number>;
  frames: number;
  written: string[];
  appState: (state: string) => void;
  longTask: (startTime: number, duration: number) => void;
}

export const speedLogRig = async () => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1_000_000 });
  mock.method(performance, "now", () => Date.now());
  const phone: Phone = {
    native: {},
    frames: 0,
    written: [],
    appState: () => {},
    longTask: () => {},
  };
  Object.assign(globalThis, {
    __speedLogPhone: phone,
    requestAnimationFrame: (run: () => void) => {
      phone.frames++;
      return setTimeout(run, FRAME_MS - (Date.now() % FRAME_MS));
    },
    cancelAnimationFrame: (id: NodeJS.Timeout) => clearTimeout(id),
    PerformanceObserver: class {
      static readonly supportedEntryTypes: readonly string[] = ["longtask"];
      constructor(heard: (list: { getEntries: () => unknown[] }) => void) {
        phone.longTask = (startTime, duration) =>
          heard({ getEntries: () => [{ startTime, duration }] });
      }
      observe() {}
      disconnect() {}
    },
  });
  const at = (path: string) => import.meta.resolve(path);
  const [timing, work, log] = await loadWithStubs<
    [
      typeof import("../lib/timing.ts"),
      typeof import("../lib/backgroundWork.ts"),
      typeof import("./appLog.ts"),
    ]
  >([at("../lib/timing.ts"), at("../lib/backgroundWork.ts"), at("./appLog.ts")], {
    expo: stubModule("export class EventEmitter { addListener() {} removeListener() {} }"),
    "react-native": stubModule(`
      const heard = new Set();
      export const AppState = { currentState: "active", addEventListener: (_, listener) => {
        heard.add(listener); return { remove: () => heard.delete(listener) }; } };
      globalThis.__speedLogPhone.appState = (state) => {
        AppState.currentState = state; for (const listener of [...heard]) listener(state); };
      export const DeviceEventEmitter = { emit() {} };`),
    "@/native/waveNative": stubModule("export const online = () => true;"),
    "@/perf/perf": stubModule(`export const PERF_ENABLED = false;
      export const perfMark = () => {}; export const registerInputLoad = () => {};
      export const registerPerfMeta = () => {}; export const perfCount = () => {};`),
    "@/native/waveAppLog": stubModule(`
      const phone = globalThis.__speedLogPhone;
      const heard = {};
      const answers = {
        timingFrameIntervalMs: () => ${FRAME_MS},
        pausedMs: () => 0,
        takeTimingHitches: () => [],
        device: () => ({ appVersion: "9.9.9" }),
        append: (text) => { phone.written.push(text); return Promise.resolve(1000); },
        stopTimingFrames: (id) => void Promise.resolve().then(() =>
          heard.timingFrames?.({ id, measured: true, count: 0, longestGapMs: 8 })),
        awaitTimingFirstFrame: (id, atMs) => void Promise.resolve().then(() =>
          heard.timingFirstFrame?.({ id, atMs: atMs + 8 })),
        backgroundTurn: () => Promise.resolve(),
      };
      export const WaveAppLog = { addListener: (name, listener) => {
        heard[name] = listener; return { remove: () => { delete heard[name]; } }; } };
      for (const name of ["startTimingFrames", "awaitTimingUiFrame", "markTimingFrames",
        "setScreen", ...Object.keys(answers)])
        WaveAppLog[name] = (...args) => {
          phone.native[name] = (phone.native[name] ?? 0) + 1;
          return answers[name]?.(...args);
        };`),
  });
  const stop = timing.startTimingFrameCollection();
  /** Time passes, a ms at a time, with the promises its timers settle. */
  const pass = async (ms: number): Promise<void> => {
    for (let passed = 0; passed < ms; passed++) {
      mock.timers.tick(1);
      await Promise.resolve();
    }
  };
  const touchEvent = (touches: number) =>
    ({
      nativeEvent: { timestamp: Date.now(), touches: Array(touches).fill(0), pageX: 9, pageY: 9 },
    }) as never;
  return {
    phone,
    timing,
    work,
    log,
    pass,
    /** What the phone was asked since the last call; starts over. */
    asked: () => {
      const { native, frames, written } = phone;
      phone.native = {};
      phone.frames = 0;
      phone.written = [];
      return { native, frames, lines: written.join("").split("\n").filter(Boolean) };
    },
    fingerDown: () => {
      work.touchStarted();
      timing.timingTouch(touchEvent(1));
    },
    fingerUp: () => {
      timing.timingTouchEnded(touchEvent(0));
      work.touchEnded(touchEvent(0));
    },
    /** A native scroll takes the finger: JS won't hear its lift. */
    takenOver: () => {
      timing.timingTouchTakenOver();
      work.touchTakenOver();
    },
    /** A render held JS for the [ms] that just passed, and the runtime said so. */
    block: (name: string, ms: number) => {
      work.renderRan(name, Date.now() - ms, ms);
      if (ms >= 50) phone.longTask(Date.now() - ms, ms);
    },
    restore: () => {
      stop();
      mock.timers.reset();
      mock.restoreAll();
    },
  };
};
