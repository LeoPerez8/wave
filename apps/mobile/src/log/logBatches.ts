/**
 * When the app log's waiting entries are written (#3390): together, a moment after the first, and
 * not while Wave is in use. Formatting a batch and crossing to native take JS time a touch or a
 * transition needs, so a batch due then asks again shortly. After a while it stops waiting for the
 * quiet, but still never writes under a finger or a transition.
 */
export interface LogBatchPorts {
  readonly write: () => void;
  /** A touch, a transition or the quiet after one is going on. */
  readonly inUse: () => boolean;
  /** A finger is down or a transition runs now. */
  readonly moving: () => boolean;
  readonly now: () => number;
  /** Runs [run] [ms] from now; returns its cancel. */
  readonly later: (ms: number, run: () => void) => () => void;
}

/** How long entries wait to be written together. */
const DELAY_MS = 2_000;
/** Waiting entries past which they're written at the next turn. */
const SOON_ENTRIES = 100;
/** How soon a held batch asks again, and how long it waits for the quiet after a touch too. */
const ASK_AGAIN_MS = 500;
const QUIET_WAIT_MS = 10_000;
/** A finger or a transition "still going" after this lost its end: the batch goes. */
const LOST_END_MS = 60_000;
/** Waiting entries past which memory matters more than the gesture. */
const MOST_ENTRIES = 1_000;

export const createLogBatches = ({ write, inUse, moving, now, later }: LogBatchPorts) => {
  let cancel: (() => void) | null = null;
  let firstAt = 0;
  let entries = 0;
  const held = (): boolean => {
    const ms = now() - firstAt;
    if (entries >= MOST_ENTRIES || ms >= LOST_END_MS) return false;
    return ms < QUIET_WAIT_MS ? inUse() : moving();
  };
  const due = (): void => {
    cancel = null;
    if (held()) cancel = later(ASK_AGAIN_MS, due);
    else write();
  };
  return {
    /** An entry came; [waiting] wait now, with it. */
    added: (waiting: number): void => {
      entries = waiting;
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
