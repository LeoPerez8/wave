import { createCoverLoads, type CoverLoad } from "@wave/core";

interface CoverLog {
  readonly route: () => string;
  readonly write: (line: string) => void;
}

// The log connects before the app starts, as the Library reads' does (`slowLibraryReads`).
let log: CoverLog | undefined;

const loads = createCoverLoads({
  now: () => performance.now(),
  route: () => log?.route() ?? "/",
  write: (line) => log?.write(line),
});

/** Connects the app-log writer and returns what writes the covers timed so far. */
export const connectCoverLoadLog = (sink: CoverLog): (() => void) => {
  log = sink;
  return loads.flush;
};

/** A song row was drawn with another cover (#2891). */
export const coverAsked = (): CoverLoad => loads.asked();
