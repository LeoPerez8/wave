// Which bugs a test could notice at all: those in code it ran. preload.mjs writes what a run
// executed, so a bug is tried only with the tests that would run into it.
import type { Bug } from "./bugs.ts";

/** One process's line: the scripts of the copy it loaded, with V8's block coverage of each. */
type Loaded = {
  readonly path: string;
  /** What Node adds at the end of a TypeScript file: a comment with its address. */
  readonly added: number;
  readonly ranges: readonly (readonly [start: number, end: number, count: number])[];
};

export type Trace = {
  /** The bugs the run went through, as [placeOf] names them. */
  readonly ran: ReadonlySet<string>;
  readonly loaded: ReadonlySet<string>;
};

const placeOf = ({ file, start }: Bug): string => `${file}\0${start}`;

/** V8 gives nested blocks, so the smallest one around a place says whether it ran. */
const wasRun = (at: number, ranges: Loaded["ranges"]): boolean => {
  let smallest = Infinity;
  let ran = true;
  for (const [start, end, count] of ranges)
    if (start <= at && at < end && end - start <= smallest) {
      smallest = end - start;
      ran = count > 0;
    }
  return ran;
};

/**
 * What [written], the lines of a run's processes, says of [bugs], by file. Null when a process
 * ended without its line: then nobody knows what it ran.
 */
export const readTrace = (
  written: string,
  bugs: ReadonlyMap<string, readonly Bug[]>,
  lengthOf: (file: string) => number | undefined,
): Trace | null => {
  const lines = written.split("\n").filter((line) => line !== "");
  const ended = lines.filter((line) => line !== "started");
  if (ended.length === 0 || ended.length * 2 !== lines.length) return null;
  const ran = new Set<string>();
  const loaded = new Set<string>();
  for (const line of ended)
    for (const { path, added, ranges } of JSON.parse(line) as Loaded[]) {
      loaded.add(path);
      // A script compiled another way, as a render test does with a screen, has other offsets:
      // any of its code may have run. Node's own type stripping keeps them.
      const length = lengthOf(path) ?? NaN;
      const end = Math.max(...ranges.map(([, to]) => to));
      const whole = end === length || end === length + added;
      for (const bug of bugs.get(path) ?? [])
        if (!whole || wasRun(bug.start, ranges)) ran.add(placeOf(bug));
    }
  return { ran, loaded };
};

/**
 * Whether a test with [trace] could notice [bug]. One that names the bug's file and never loaded it
 * may read it another way.
 */
export const couldNotice = (trace: Trace | null, bug: Bug, names: boolean): boolean =>
  trace === null || trace.ran.has(placeOf(bug)) || (names && !trace.loaded.has(bug.file));
