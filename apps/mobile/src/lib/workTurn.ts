type Schedule = (ms: number, run: () => void) => () => void;

const timer: Schedule = (ms, run) => {
  const id = setTimeout(run, ms);
  return () => clearTimeout(id);
};

/**
 * With no display frames Android can deliver JS timers 250 ms apart.
 * A native promise hands control back to the event loop between slices,
 * including to AppState and playback events, without waiting for a frame.
 * Preserve real deadlines and foreground scheduling.
 */
export const createWorkTurn =
  (
    backgrounded: () => boolean,
    nativeTurn: (() => Promise<void>) | undefined,
    later: Schedule = timer,
  ): Schedule =>
  (ms, run) => {
    if (ms > 0 || !backgrounded() || !nativeTurn) return later(ms, run);
    let cancelled = false;
    let cancelTimer: (() => void) | undefined;
    const fallback = () => {
      if (!cancelled) cancelTimer = later(0, run);
    };
    nativeTurn().then(() => {
      if (cancelled) return;
      if (backgrounded()) run();
      else fallback();
    }, fallback);
    return () => {
      cancelled = true;
      cancelTimer?.();
    };
  };
