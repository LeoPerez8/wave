/**
 * SQLite's WAL checkpoints, off the JS thread (#2467). The main connection
 * writes on the JS thread, and by default its commit runs a checkpoint once the
 * WAL holds 1,000 pages: it copies them into the database file and syncs both,
 * holding the thread 50 ms to 1 s on the emulator. The lyrics index's first
 * fill dirtied about 90 pages a song, so one song in eleven paid for one.
 *
 * Instead, a write asks for a checkpoint, and one runs [delayMs] later on a
 * connection of its own through SQLite's asynchronous API, copying what every
 * write since has added. PASSIVE takes no lock a reader or the writer waits on,
 * though both still share the disk with it. Two connections checkpointing and
 * writing at once need SQLite 3.51.3 or later (its "WAL-reset bug" could corrupt
 * the file before); expo-sqlite bundles 3.53.3. The main connection's own checkpoint always stays on, so the WAL is
 * bounded whatever happens here: at SQLite's 1,000 pages until one of these has
 * worked and again as soon as one fails, and at `FELL_BEHIND_PAGES` between.
 */

/** SQLite's own checkpoint threshold, in pages: the main connection's while none runs here. */
export const DEFAULT_CHECKPOINT_PAGES = 1000;

/** The main connection's threshold while checkpoints work here: only when they fell behind. */
export const FELL_BEHIND_PAGES = 4000;

/** How long after a write its checkpoint waits, so a run of writes shares one. */
export const CHECKPOINT_DELAY_MS = 1000;

/** Copies the WAL into the database without blocking anyone. */
export const PASSIVE_CHECKPOINT = "PRAGMA wal_checkpoint(PASSIVE)";

export interface WalCheckpoints {
  /** The main connection wrote: a checkpoint runs within [delayMs], once for many writes. */
  readonly wrote: () => void;
}

/** The part of a connection a checkpoint uses: expo-sqlite's asynchronous one. */
export interface CheckpointConnection {
  execAsync(statements: string): Promise<void>;
}

export const walCheckpoints = ({
  open,
  mainThreshold,
  schedule,
  failed = () => {},
  delayMs = CHECKPOINT_DELAY_MS,
}: {
  /** Opens the checkpoints' own connection, on the first one and again after a failure to open. */
  readonly open: () => Promise<CheckpointConnection>;
  /** Sets how many WAL pages make the main connection checkpoint by itself. */
  readonly mainThreshold: (pages: number) => void;
  readonly schedule: (ms: number, run: () => void) => void;
  /** Told of the first failure only: a broken connection would fail after every write. */
  readonly failed?: (cause: unknown) => void;
  readonly delayMs?: number;
}): WalCheckpoints => {
  let connection: Promise<CheckpointConnection> | null = null;
  let threshold = DEFAULT_CHECKPOINT_PAGES;
  let told = false;
  let waiting = false;
  let running = false;
  let again = false;

  const setThreshold = (pages: number): void => {
    if (pages === threshold) return;
    mainThreshold(pages);
    threshold = pages;
  };

  const checkpoint = async (): Promise<void> => {
    try {
      connection ??= open().catch((cause: unknown) => {
        connection = null;
        throw cause;
      });
      await (await connection).execAsync(PASSIVE_CHECKPOINT);
      setThreshold(FELL_BEHIND_PAGES);
    } catch (cause) {
      if (!told) failed(cause);
      told = true;
      setThreshold(DEFAULT_CHECKPOINT_PAGES);
    }
  };

  const run = async (): Promise<void> => {
    waiting = false;
    running = true;
    try {
      await checkpoint();
    } finally {
      running = false;
    }
    if (!again) return;
    again = false;
    wrote();
  };

  const wrote = (): void => {
    if (waiting) return;
    // Writes during a checkpoint get the next one, after it.
    if (running) {
      again = true;
      return;
    }
    waiting = true;
    schedule(delayMs, () => void run());
  };

  return { wrote };
};
