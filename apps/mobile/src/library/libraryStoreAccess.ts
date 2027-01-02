import type { LibraryDatabase, SqliteDriver } from "@wave/client";
import {
  finishReplaySnapshot,
  finishReplaySteps,
  NotReplayable,
  sharedReplays,
  type ReplayedRead,
  type ReplayWait,
} from "@wave/client/db/offThreadReads";
import { markShuffleWrites, type ShuffleMark } from "@wave/client/db/shuffleSongs";
import { databaseWrites } from "@wave/client/db/libraryQueries";
import { SyncLibraryReads } from "./syncLibraryReads.ts";
import { BackgroundReads, backgroundReadWait } from "./backgroundReads.ts";
import { finishSteps } from "@wave/core";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import {
  heldLibraryRead,
  libraryReadStaysHere as readsHere,
  timeLibraryRead,
} from "@/log/slowLibraryReads";
import { runLibraryWrite } from "./libraryWrites";
import { markLibraryRows } from "./libraryRows.ts";

export class LibraryStoreError extends Data.TaggedError("LibraryStoreError")<{
  readonly operation: string;
  readonly cause: unknown;
}> {
  // Overrides Error's message, which logs and String(error) read through the base class.
  // fallow-ignore-next-line unused-class-member
  override get message(): string {
    return `Library store failed to ${this.operation}: ${String(this.cause)}`;
  }
}

/** The block log's name for a read's passes and row mapping: whose read it is. */
const readReplayOf = (operation: string): string => `Library read: ${operation}`;
/** Passed as a stepped read's slice: its steps go by the read's own name (`readReplayOf`). */
export const LIBRARY_READ_REPLAY = "Library read replay";
/** The block log's name for the steps that sum the play history while the kept totals settle. */
export const PLAY_TOTALS_FALLBACK = "play totals fallback";

/** A synchronous write on the JS thread, named for the block log (`runLibraryWrite`). */
const writeAttempt = <A>(operation: string, run: () => A): Effect.Effect<A, LibraryStoreError> =>
  Effect.try({
    try: () => runLibraryWrite(operation, run),
    catch: (cause) => new LibraryStoreError({ operation, cause }),
  });

export const now = () => performance.now();

/**
 * What every part of the Library store reads and writes through, over [db] and the read
 * connections [reads] (none in tests and desktop benches). The store makes one and hands it
 * to each subject's module.
 */
export const libraryStoreAccess = (
  db: LibraryDatabase,
  reads: SqliteDriver["Service"]["reads"],
) => {
  // Callers asking for the same read at once share one replay (#1452).
  const replays = reads === undefined ? undefined : sharedReplays(reads, now);

  // A read on this connection, on the JS thread: tests and desktop benches, the reads
  // that must finish in their task (`SyncLibraryReads`) and the few that can't replay.
  const readHere = <A>(
    operation: string,
    run: (db: LibraryDatabase) => A,
    rows?: (result: A) => number,
  ): A => timeLibraryRead(operation, () => run(db), rows);

  const readOffThread = async <A>(
    operation: string,
    run: (db: LibraryDatabase) => A,
    rows: ((result: A) => number) | undefined,
    replay: (name: string) => Promise<ReplayedRead<A>>,
  ): Promise<A> => {
    let replayed: ReplayedRead<A>;
    try {
      replayed = await replay(readReplayOf(operation));
    } catch (cause) {
      // The synchronous read is the reference: it gives the result, or the error, it
      // always did. A read that can't replay is named once in the app log.
      if (cause instanceof NotReplayable) readsHere(operation, cause);
      return readHere(operation, run, rows);
    }
    heldLibraryRead(operation, replayed.heldMs, replayed.value, rows);
    return replayed.value;
  };

  // A read whose working out is Core's steps (#1451): off the thread, the statements
  // replay, then the steps run in replay slices named [slice] in the block log, so the work
  // holds the thread no longer than its rows' mapping. On this connection, the read and its
  // steps run whole.
  const readSteppedOffThread = async <R, A>(
    replay: NonNullable<typeof replays>,
    operation: string,
    slice: string,
    read: (db: LibraryDatabase) => R,
    steps: (read: R) => Generator<void, A>,
    rows: ((result: A) => number) | undefined,
    wait: ReplayWait | undefined,
  ): Promise<A> => {
    let replayed: ReplayedRead<R>;
    try {
      replayed = await replay(read, wait, readReplayOf(operation));
    } catch (cause) {
      if (cause instanceof NotReplayable) readsHere(operation, cause);
      return readHere(operation, (here) => finishSteps(steps(read(here))), rows);
    }
    const name = slice === LIBRARY_READ_REPLAY ? readReplayOf(operation) : slice;
    const worked = await finishReplaySteps(steps(replayed.value), now, name, wait);
    heldLibraryRead(operation, replayed.heldMs + worked.heldMs, worked.value, rows);
    return worked.value;
  };

  // A read on this connection ([here]) in the tests, the desktop benches and the reads that
  // must finish in their task (`SyncLibraryReads`), else replayed off the thread ([offThread]):
  // a background job's (`BackgroundReads`) waiting out a menu press before each JS step (#1652).
  const readBoundary = <A>(
    operation: string,
    here: () => A,
    offThread: (replay: NonNullable<typeof replays>, wait: ReplayWait | undefined) => Promise<A>,
  ): Effect.Effect<A, LibraryStoreError> =>
    Effect.flatMap(Effect.service(SyncLibraryReads), (sync) =>
      sync || replays === undefined
        ? Effect.try({
            try: here,
            catch: (cause) => new LibraryStoreError({ operation, cause }),
          })
        : Effect.flatMap(Effect.service(BackgroundReads), (background) =>
            Effect.tryPromise({
              try: () => offThread(replays, background ? backgroundReadWait : undefined),
              catch: (cause) => new LibraryStoreError({ operation, cause }),
            }),
          ),
    );
  // Every read shares this boundary: [run] reads through the database it's handed, which
  // each read names `db` too, so the main connection is out of its reach.
  // Row counts are inspected only on the slow path; named bundles count the rows
  // they actually returned.
  const attempt = <A>(
    operation: string,
    run: (db: LibraryDatabase) => A,
    rows?: (result: A) => number,
  ): Effect.Effect<A, LibraryStoreError> =>
    readBoundary(
      operation,
      () => readHere(operation, run, rows),
      (replay, wait) => readOffThread(operation, run, rows, (name) => replay(run, wait, name)),
    );
  // A completed snapshot still observes the menu wait, error boundary and read timing.
  const finishSnapshot = <A>(
    operation: string,
    finish: () => A,
    rows: (result: A) => number,
  ): Effect.Effect<A, LibraryStoreError> =>
    readBoundary(
      operation,
      () => readHere(operation, finish, rows),
      (_, wait) =>
        readOffThread(operation, finish, rows, (name) =>
          finishReplaySnapshot(finish, now, name, wait),
        ),
    );
  // `attempt` for a read whose working out runs in steps (`readSteppedOffThread`).
  const attemptStepped = <R, A>(
    operation: string,
    slice: string,
    read: (db: LibraryDatabase) => R,
    steps: (read: R) => Generator<void, A>,
    rows?: (result: A) => number,
  ): Effect.Effect<A, LibraryStoreError> =>
    readBoundary(
      operation,
      () => readHere(operation, (d) => finishSteps(steps(read(d))), rows),
      (replay, wait) => readSteppedOffThread(replay, operation, slice, read, steps, rows, wait),
    );
  // One read function per input (#1589): a replay fetches ahead what the same function read
  // last time, so a read made anew on each call ran each of its statements in a pass of its own.
  const keptReads = <I, A>(
    keyOf: (input: I) => string,
    make: (input: I) => (db: LibraryDatabase) => A,
  ) => {
    const made = new Map<string, (db: LibraryDatabase) => A>();
    return (input: I): ((db: LibraryDatabase) => A) => {
      const key = keyOf(input);
      const kept = made.get(key);
      if (kept !== undefined) {
        made.delete(key);
        made.set(key, kept);
        return kept;
      }
      const read = make(input);
      made.set(key, read);
      if (made.size > 8) made.delete(made.keys().next().value!);
      return read;
    };
  };
  // Every write on this connection and others, as SQLite counts them: a scan's cleanup
  // (`filesGone`) with nothing written since the last one has nothing left to do.
  const writes = () => databaseWrites(db);
  /** `writes`, or null when they can't be read: what a kept read is stamped with. */
  const writesNow = (): string | null => {
    try {
      return writes();
    } catch {
      return null;
    }
  };
  // A whole list Even Shuffle takes its songs from, with the mark taken before it was asked for
  // (`markLibraryRows`): an off-thread read sees every write made before that.
  const markedList = <Row extends object>(
    read: Effect.Effect<readonly Row[], LibraryStoreError>,
  ): Effect.Effect<readonly Row[], LibraryStoreError> =>
    Effect.suspend(() => {
      let mark: ShuffleMark | null = null;
      try {
        mark = markShuffleWrites(db);
      } catch {
        // Without a mark the list isn't trusted, and Even Shuffle reads its songs.
      }
      return Effect.tap(read, (rows) => Effect.sync(() => markLibraryRows(rows, mark)));
    });
  return {
    db,
    attempt,
    attemptStepped,
    finishSnapshot,
    keptReads,
    markedList,
    readBoundary,
    readHere,
    readSteppedOffThread,
    writeAttempt,
    writes,
    writesNow,
  };
};

export type LibraryStoreAccess = ReturnType<typeof libraryStoreAccess>;
