import { nextRecapCalendarStep, recapCalendarStep, releasedRecaps } from "@wave/core";
import type { RecapPeriod } from "@wave/core";

/** Years back whose months mark the zone: two zones that agree this far are taken as one. */
const ZONE_YEARS = 10;

/**
 * The local time zone as Recap counts in it: its offset at the start of each month, which is where
 * a month's plays begin and end. Never its name, which only `Intl` gives: on Android each ask
 * builds a formatter in Java, on Home's first render (#2705).
 */
export const monthZone = (now: number): string => {
  const year = new Date(now).getFullYear();
  const offsets: number[] = [];
  for (let month = -12 * ZONE_YEARS; month <= 12; month++)
    offsets.push(new Date(year, month, 1).getTimezoneOffset());
  return offsets.join();
};

export interface RecapHistoryVersion {
  readonly get: () => number;
  readonly subscribe: (changed: () => void) => () => void;
}
export interface RecapAvailability {
  readonly get: () => readonly RecapPeriod[] | undefined;
  readonly attach: (
    active: boolean,
    changed: () => void,
  ) => {
    readonly setActive: (active: boolean) => void;
    readonly detach: () => void;
  };
  /** Foreground, clock/timezone check, or explicit retry; never starts work while hidden. */
  readonly check: () => void;
}

/** Reads and retains qualifying periods. Only released periods reach consumers. */
export const shareRecapAvailability = (options: {
  readonly version: RecapHistoryVersion;
  readonly read: (now: number, signal: AbortSignal) => Promise<readonly RecapPeriod[]>;
  readonly schedule: (ms: number, run: () => void) => () => void;
  readonly retained?: {
    readonly get: () => readonly RecapPeriod[] | undefined;
    readonly set: (value: readonly RecapPeriod[] | undefined) => void;
  };
  readonly now?: () => number;
  readonly monotonic?: () => number;
  readonly zone?: () => string;
}): RecapAvailability => {
  const now = options.now ?? Date.now;
  const monotonic = options.monotonic ?? (() => performance.now());
  const zone = options.zone ?? (() => monthZone(now()));
  const clients = new Set<{ active: boolean; changed: () => void }>();
  let eligible = options.retained?.get();
  let cachedFor: string | undefined;
  let wanted: string;
  let clockVersion = 0;
  let wall = now();
  let mono = monotonic();
  let running: { key: string; abort: AbortController } | undefined;
  let cancelStart: (() => void) | undefined;
  let cancelClock: (() => void) | undefined;
  let stopVersion: (() => void) | undefined;
  let failedFor: string | undefined;
  const active = () => [...clients].some((client) => client.active);
  const key = (): string => {
    const at = now();
    const tick = monotonic();
    if (Math.abs(at - wall - (tick - mono)) > 2000) clockVersion++;
    wall = at;
    mono = tick;
    const date = new Date(at);
    return `${options.version.get()}/${recapCalendarStep(at)}/${date.getTimezoneOffset()}/${zone()}/${clockVersion}`;
  };
  wanted = key();
  const same = (value: readonly RecapPeriod[] | undefined, next: readonly RecapPeriod[]) =>
    value !== undefined &&
    value.length === next.length &&
    value.every(
      (period, i) =>
        period.kind === next[i]!.kind &&
        period.year === next[i]!.year &&
        (period.kind !== "month" || (next[i]!.kind === "month" && period.month === next[i]!.month)),
    );

  let snapshot: readonly RecapPeriod[] | undefined;
  let snapshotStep: number | undefined;
  const get = () => {
    if (!eligible) return undefined;
    const at = now();
    const step = recapCalendarStep(at);
    if (step !== snapshotStep) {
      const released = releasedRecaps(eligible, at);
      if (!same(snapshot, released)) snapshot = released;
      snapshotStep = step;
    }
    return snapshot;
  };
  // A visit can see a new calendar period before the observer finishes its refresh.
  let published = get();

  const update = (): void => {
    if (!active()) {
      running?.abort.abort();
      cancelStart?.();
      cancelStart = undefined;
      cancelClock?.();
      cancelClock = undefined;
      return;
    }
    wanted = key();
    if (running !== undefined && running.key !== wanted) running.abort.abort();
    if (cancelClock === undefined) {
      const boundary = nextRecapCalendarStep(now());
      cancelClock = options.schedule(Math.max(1, Math.min(30_000, boundary - now())), () => {
        cancelClock = undefined;
        failedFor = undefined;
        update();
      });
    }
    if (
      running !== undefined ||
      cancelStart !== undefined ||
      cachedFor === wanted ||
      failedFor === wanted
    )
      return;
    cancelStart = options.schedule(0, () => {
      cancelStart = undefined;
      if (!active()) return;
      const entry = { key: wanted, abort: new AbortController() };
      running = entry;
      // The reader waits for a cancellable free turn before every bounded SQL/CPU stage.
      Promise.resolve()
        .then(() => {
          if (entry.abort.signal.aborted || !active()) return undefined;
          entry.key = wanted = key();
          return options.read(now(), entry.abort.signal);
        })
        .then(
          (next) => {
            if (next === undefined || entry.abort.signal.aborted || !active()) return;
            wanted = key();
            if (entry.key !== wanted) return;
            cachedFor = entry.key;
            failedFor = undefined;
            if (!same(eligible, next)) {
              eligible = next;
              snapshotStep = undefined;
              options.retained?.set(next);
            }
            const released = get();
            if (released && !same(published, released)) {
              published = released;
              for (const client of clients) client.changed();
            }
          },
          () => {
            if (!entry.abort.signal.aborted) failedFor = entry.key;
          },
        )
        .finally(() => {
          if (running === entry) running = undefined;
          update();
        });
    });
  };
  return {
    get,
    check: () => {
      failedFor = undefined;
      update();
    },
    attach: (initiallyActive, changed) => {
      const client = { active: initiallyActive, changed };
      clients.add(client);
      stopVersion ??= options.version.subscribe(() => {
        failedFor = undefined;
        update();
      });
      failedFor = undefined;
      update();
      return {
        setActive: (visible) => {
          if (client.active === visible) return;
          client.active = visible;
          failedFor = undefined;
          update();
        },
        detach: () => {
          clients.delete(client);
          if (clients.size === 0) {
            stopVersion?.();
            stopVersion = undefined;
          }
          update();
        },
      };
    },
  };
};

/** Bind the real sight/settlement/activity sources synchronously, without waiting for a React commit. */
export const observeRecapAvailability = (
  cache: RecapAvailability,
  ready: { readonly get: () => boolean; readonly subscribe: (changed: () => void) => () => void },
  changed: () => void,
): (() => void) => {
  const client = cache.attach(ready.get(), changed);
  const update = () => {
    client.setActive(ready.get());
    cache.check();
  };
  const stop = ready.subscribe(update);
  update();
  return () => {
    stop();
    client.detach();
  };
};
