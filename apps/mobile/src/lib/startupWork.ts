/**
 * Background turns require global settlement, then three uninterrupted quiet frame intervals.
 * A job of many short slices may share one window (`whenFreeInWindow`).
 * Backgrounded, there's no screen to protect (and frames may not run): free turns alone pace them.
 */

/**
 * How long after a quiet window opens `whenFreeInWindow` may still start a slice in it. Under the
 * 400 ms of quiet Core asks after a touch, so a window never outlives one.
 */
const WINDOW_MS = 120;

interface Ports {
  readonly now: () => number;
  readonly intervalMs?: () => number;
  readonly isSettled: () => boolean;
  /** A touch or its quiet, a transition or a menu press is going on: no window is shared. */
  readonly interacting?: () => boolean;
  /** Wave isn't in the foreground; [subscribe] also fires when that changes. */
  readonly backgrounded?: () => boolean;
  readonly subscribe: (listener: () => void) => () => void;
  readonly request: (run: () => void) => number;
  readonly cancel: (id: number) => void;
  readonly whenFree: (run: () => void) => () => void;
}

export const createStartupWork = (ports: Ports) => {
  const quietGap = () => {
    const interval = ports.intervalMs?.() ?? 0;
    return 1.5 * (interval > 0 ? interval : 1000 / 60);
  };
  const away = () => ports.backgrounded?.() === true;
  const waiting: { run: () => void; shares: boolean }[] = [];
  let frame: number | undefined;
  let cancelTurn: (() => void) | undefined;
  let previous: number | undefined;
  let intervals = 0;
  let quiet = false;
  /** When the quiet window under way opened. */
  let openedAt: number | undefined;
  let disposed = false;
  const reset = () => {
    if (frame !== undefined) ports.cancel(frame);
    frame = undefined;
    cancelTurn?.();
    cancelTurn = undefined;
    previous = undefined;
    intervals = 0;
    quiet = false;
    openedAt = undefined;
  };
  const stale = () => previous === undefined || ports.now() - previous > quietGap();
  const windowOpen = () =>
    openedAt !== undefined &&
    ports.now() - openedAt < WINDOW_MS &&
    ports.isSettled() &&
    ports.interacting?.() !== true;
  const arm = (): void => {
    if (disposed || waiting.length === 0 || (!away() && !ports.isSettled())) return;
    if (!quiet && !away()) {
      frame ??= ports.request(sample);
      return;
    }
    cancelTurn ??= ports.whenFree(() => {
      cancelTurn = undefined;
      // Navigation may have begun after the free turn was requested.
      if (!away() && (!ports.isSettled() || stale())) {
        const shared = waiting[0]?.shares === true && windowOpen();
        if (!shared || waiting.length > 1) {
          // A job that came meanwhile goes first, in a window of its own.
          if (shared) waiting.push(waiting.shift()!);
          reset();
          arm();
          return;
        }
      }
      try {
        waiting.shift()?.run();
      } finally {
        arm();
      }
    });
  };
  const sample = () => {
    frame = undefined;
    if (!ports.isSettled()) {
      reset();
      return;
    }
    const now = ports.now();
    // Use the display cadence, including power-saving 30Hz; a late frame restarts the window.
    if (previous !== undefined) intervals = now - previous <= quietGap() ? intervals + 1 : 0;
    previous = now;
    quiet = intervals >= 3;
    if (quiet) openedAt = now;
    arm();
  };
  const stop = ports.subscribe(() => {
    reset();
    arm();
  });
  const enqueue = (run: () => void, shares: boolean): (() => void) => {
    if (waiting.length === 0 && stale() && !(shares && windowOpen())) reset();
    const waiter = { run, shares };
    waiting.push(waiter);
    arm();
    return () => {
      const index = waiting.indexOf(waiter);
      if (index === -1) return;
      waiting.splice(index, 1);
      if (index === 0) {
        cancelTurn?.();
        cancelTurn = undefined;
      }
      if (waiting.length === 0) reset();
      else arm();
    };
  };
  return {
    whenFree: (run: () => void): (() => void) => enqueue(run, false),
    /**
     * As `whenFree`, for a job of many short slices: each still takes its own free turn, but one
     * that comes while the quiet window is open (`WINDOW_MS`) needs no new quiet frames. A touch,
     * a transition or another job waiting closes the window before the next slice.
     */
    whenFreeInWindow: (run: () => void): (() => void) => enqueue(run, true),
    dispose: () => {
      disposed = true;
      stop();
      reset();
      waiting.length = 0;
    },
  };
};
