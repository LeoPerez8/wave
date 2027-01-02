import type { SlowRead } from "@wave/core";

import { createLibraryReadTiming } from "./libraryReadTiming.ts";

const listeners = new Set<(read: SlowRead) => void>();

interface ReadLog {
  readonly route: () => string;
  readonly write: (line: string) => void;
  /** Counts a read too short for a line of its own; without it each slow read makes one. */
  readonly count?: (read: SlowRead) => void;
}

// The log connects before the app starts. Keeping native imports on its side
// also lets desktop benches run the real store's read boundary unchanged.
let log: ReadLog | undefined;

/** Slow-screen timing can attach without putting its collector on fast reads. */
export const onSlowLibraryRead = (listener: (read: SlowRead) => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Every build, including the headless Library store; independent of EXPO_PUBLIC_WAVE_PERF. */
const timing = createLibraryReadTiming({
  now: () => performance.now(),
  route: () => log?.route() ?? "/",
  write: (line) => log?.write(line),
  count: (read) => {
    if (log?.count === undefined) return false;
    log.count(read);
    return true;
  },
  schedule: (flush, delay) => {
    const timer = setTimeout(flush, delay);
    return () => clearTimeout(timer);
  },
  onSlowRead: (read) => {
    for (const listener of listeners) listener(read);
  },
});

/** Connects the existing app-log writer and returns its forced-flush collector. */
export const connectLibraryReadLog = (sink: ReadLog): (() => void) => {
  log = sink;
  return timing.flush;
};

/** Process totals. Compare consecutive perf samples to include sub-budget reads. */
export const libraryReadTotals = timing.totals;
export const timeLibraryRead = timing.read;
/** An off-thread read's JS time, measured by the read itself. */
export const heldLibraryRead = timing.held;

/** Writes the Library's slow opening (`libraryOpening.ts`), once the log is connected. */
export const libraryOpeningSlow = (line: string): void => log?.write(line);

const namedHere = new Set<string>();
/**
 * A read that can't leave the JS thread (#1348: it writes, or asks the
 * connection about itself) runs here instead; the app log names it once.
 */
export const libraryReadStaysHere = (operation: string, reason: Error): void => {
  if (namedHere.has(operation)) return;
  namedHere.add(operation);
  // not UI text: the app log's line
  log?.write(`Read "${operation}" runs on the JS thread: ${reason.message}`);
};
