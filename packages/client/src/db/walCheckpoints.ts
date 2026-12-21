/**
 * SQLite's WAL checkpoints, off the JS thread (#2467). The main connection
 * writes on the JS thread, and by default its commit runs a checkpoint once the
 * WAL holds 1,000 pages: it copies them into the database file and syncs both,
 * holding the thread 50 ms to 1 s on the emulator. The lyrics index's first
 * fill dirtied about 90 pages a song, so one song in eleven paid for one.
 *
 * Instead, a write asks for a checkpoint, and one runs [delayMs] later on a
 * connection of its own through SQLite's asynchronous API, copying what every
 * write since has added. PASSIVE never waits on, or holds up, a reader or the
 * writer. The main connection keeps its own checkpoint for a WAL this one let
 * grow past `WRITE_CONNECTION_AUTOCHECKPOINT` pages.
 */

/** The main connection's own checkpoint, in pages: only when this one fell behind. */
export const WRITE_CONNECTION_AUTOCHECKPOINT = 4000;

/** How long after a write its checkpoint waits, so a run of writes shares one. */
export const CHECKPOINT_DELAY_MS = 1000;

/** Copies the WAL into the database without blocking anyone. */
export const PASSIVE_CHECKPOINT = "PRAGMA wal_checkpoint(PASSIVE)";

export interface WalCheckpoints {
  /** The main connection wrote: a checkpoint runs within [delayMs], once for many writes. */
  readonly wrote: () => void;
}

export const walCheckpoints = ({
  checkpoint,
  schedule,
  failed = () => {},
  delayMs = CHECKPOINT_DELAY_MS,
}: {
  /** Runs a passive checkpoint on another connection, off the JS thread. */
  readonly checkpoint: () => Promise<void>;
  readonly schedule: (ms: number, run: () => void) => void;
  readonly failed?: (cause: unknown) => void;
  readonly delayMs?: number;
}): WalCheckpoints => {
  let waiting = false;
  let running = false;
  let again = false;

  const run = (): void => {
    waiting = false;
    running = true;
    checkpoint()
      .catch(failed)
      .finally(() => {
        running = false;
        if (!again) return;
        again = false;
        wrote();
      });
  };

  const wrote = (): void => {
    if (waiting) return;
    // Writes during a checkpoint get the next one, after it.
    if (running) {
      again = true;
      return;
    }
    waiting = true;
    schedule(delayMs, run);
  };

  return { wrote };
};
