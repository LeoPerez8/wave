/**
 * Library Health's Leave as Is marks (Core's `healthMark`): a few synced preferences (Core's
 * `healthMarkBuckets`), so a mark made on one phone holds on every phone of the Wave account,
 * and signed out they stay on this one.
 */
import {
  HEALTH_MARK_BUCKETS,
  healthMarkBuckets,
  readHealthMarkBucket,
  storedHealthMarkBucket,
} from "@wave/core";
import { persistedSetting } from "@/lib/persistedSetting";

/** The marks as Library Health reads and writes them. */
export interface HealthMarks {
  readonly get: () => ReadonlySet<string>;
  /** Keeps [marks]; false when the Wave account couldn't keep them, and nothing changes. */
  readonly set: (marks: ReadonlySet<string>) => boolean;
  /** Calls [listener] when marks come from the Wave account (another phone); gives its stop. */
  readonly onPulled: (listener: () => void) => () => void;
}

const sameMarks = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  a.size === b.size && [...a].every((mark) => b.has(mark));

const pulledListeners = new Set<() => void>();
/** Whether a change comes from here (a mark, an Undo, a load), not from the Wave account. */
let here = false;
let merged: ReadonlySet<string> | null = null;

const buckets = Array.from({ length: HEALTH_MARK_BUCKETS }, (_, bucket) =>
  persistedSetting<ReadonlySet<string>>({
    key: `health.marks.${bucket}`,
    synced: true,
    read: readHealthMarkBucket,
    write: storedHealthMarkBucket,
    equals: sameMarks,
    onValue: () => {
      merged = null;
      if (!here) for (const listener of pulledListeners) listener();
    },
  }),
);

const fromHere = <A>(change: () => A): A => {
  here = true;
  try {
    return change();
  } finally {
    here = false;
  }
};

const set = (marks: ReadonlySet<string>): boolean => {
  const next = healthMarkBuckets(marks);
  if (next === null) return false;
  fromHere(() => next.forEach((bucketMarks, i) => buckets[i]?.set(bucketMarks)));
  return true;
};

const union = (): ReadonlySet<string> =>
  fromHere(() => new Set(buckets.flatMap((bucket) => [...bucket.get()])));

const get = (): ReadonlySet<string> => (merged ??= union());

export const healthMarks: HealthMarks = {
  get,
  set,
  onPulled: (listener) => {
    pulledListeners.add(listener);
    return () => {
      pulledListeners.delete(listener);
    };
  },
};
