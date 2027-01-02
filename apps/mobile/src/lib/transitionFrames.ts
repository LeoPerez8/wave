/** Clock/frame ports keep lifecycle behavior testable without a device or a resting loop. */
import { lateFrame, type LaneFrames, type TimingFrames } from "@wave/core";
import type { TimingTransition } from "./timingSession";

interface Ports {
  readonly now: () => number;
  readonly request: (callback: () => void) => number;
  readonly cancel: (id: number) => void;
  readonly intervalMs: () => number;
  /** Asks for the interval at every frame, as before #3390, for a perf build to compare with. */
  readonly intervalEachFrame?: boolean;
  readonly uiStart: (id: number, ageMs: number) => void;
  readonly uiStop: (id: number) => Promise<TimingFrames | null>;
  /** A settled transition's late frames, once the UI thread answered or gave up. */
  readonly report: (event: TimingTransition, lanes: LaneFrames) => void;
}

/** The display's interval is asked again this long after the last answer, whatever the gaps. */
const INTERVAL_LASTS_MS = 100;
/** Whether [gap] is about one [interval]; an unknown one (0) fits nothing. */
const fits = (gap: number, interval: number): boolean =>
  gap > interval * 0.75 && gap < interval * 1.1;

export const createTransitionFrames = (ports: Ports) => {
  let active: {
    event: TimingTransition;
    last: number;
    count: number;
    longestGapMs: number;
    frame: number;
    interval: number;
    intervalAt: number;
  } | null = null;
  let disposed = false;
  const waiting = new Set<Promise<void>>();
  const sample = (at: number) => {
    if (active === null) return;
    const gap = at - active.last;
    // The interval takes a native call, so a frame that fits the last one, still fresh, doesn't
    // ask (#3390). A display that changed rate shows in the gaps, or within the 100 ms.
    if (
      ports.intervalEachFrame ||
      at - active.intervalAt >= INTERVAL_LASTS_MS ||
      !fits(gap, active.interval)
    ) {
      active.interval = ports.intervalMs();
      active.intervalAt = at;
    }
    if (lateFrame(gap, active.interval)) {
      active.count++;
    }
    active.longestGapMs = Math.max(active.longestGapMs, gap);
    active.last = at;
  };
  const tick = (expected: number) => {
    if (active?.event.id !== expected) return;
    sample(ports.now());
    active.frame = ports.request(() => tick(expected));
  };
  const stop = (event: TimingTransition) => {
    if (active?.event.id !== event.id) return;
    const settled = event.phase === "settled";
    if (settled) sample(ports.now());
    const result = active;
    active = null;
    ports.cancel(result.frame);
    const { count, longestGapMs } = result;
    const JS = { count, longestGapMs };
    const task = ports
      .uiStop(event.id)
      .then((frames) => {
        if (disposed || !settled) return;
        ports.report(event, frames === null ? { JS } : { JS, UI: frames });
      })
      .catch(() => {
        // Unsupported/tearing-down native collection is unmeasured, never a fabricated zero.
        if (!disposed && settled) ports.report(event, { JS });
      });
    waiting.add(task);
    void task.finally(() => waiting.delete(task));
  };
  return {
    transition: (event: TimingTransition) => {
      if (disposed) return;
      if (event.phase !== "start") {
        stop(event);
        return;
      }
      if (active !== null) stop({ ...active.event, phase: "cancelled" });
      ports.uiStart(event.id, Math.max(0, ports.now() - event.at));
      active = {
        event,
        last: event.at,
        count: 0,
        longestGapMs: 0,
        interval: 0,
        intervalAt: event.at,
        frame: ports.request(() => tick(event.id)),
      };
    },
    flush: async () => {
      await Promise.all(waiting);
    },
    dispose: () => {
      if (active !== null) stop({ ...active.event, phase: "cancelled" });
      disposed = true;
    },
  };
};
