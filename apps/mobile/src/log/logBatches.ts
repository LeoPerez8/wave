/**
 * When the app log's waiting entries are written (#3390): together, a moment after the first, and
 * not while Wave is in use. Formatting a batch and crossing to native take JS time a touch or a
 * transition needs, so a batch due then asks again shortly, for a limited time.
 */
export interface LogBatchPorts {
  readonly write: () => void;
  /** A touch, a transition or the quiet after one is going on. */
  readonly inUse: () => boolean;
  readonly now: () => number;
  /** Runs [run] [ms] from now; returns its cancel. */
  readonly later: (ms: number, run: () => void) => () => void;
}

/** How long entries wait to be written together. */
const DELAY_MS = 2_000;
/** Waiting entries past which they're written at the next turn. */
const SOON_ENTRIES = 100;
/** How soon a held batch asks again, and how long a batch may be held in all. */
const ASK_AGAIN_MS = 500;
const HELD_MAX_MS = 10_000;

export const createLogBatches = ({ write, inUse, now, later }: LogBatchPorts) => {
  let cancel: (() => void) | null = null;
  let firstAt = 0;
  const due = (): void => {
    cancel = null;
    if (now() - firstAt < HELD_MAX_MS && inUse()) cancel = later(ASK_AGAIN_MS, due);
    else write();
  };
  return {
    /** An entry came; [waiting] wait now, with it. */
    added: (waiting: number): void => {
      if (cancel === null) firstAt = now();
      else if (waiting !== SOON_ENTRIES) return;
      cancel?.();
      cancel = later(waiting >= SOON_ENTRIES ? 0 : DELAY_MS, due);
    },
    /** The entries were taken, by this batch or something that couldn't wait. */
    taken: (): void => {
      cancel?.();
      cancel = null;
    },
  };
};
