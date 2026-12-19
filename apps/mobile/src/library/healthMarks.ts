/**
 * Library Health's Leave as Is marks (Core's `healthMark`): where they're kept. For now on the
 * phone; syncing them with the Wave account (#2434) swaps this store and nothing else.
 */
import { persistedSetting } from "@/lib/persistedSetting";

/** The marks as Library Health reads and writes them. */
export interface HealthMarks {
  readonly get: () => ReadonlySet<string>;
  readonly set: (marks: ReadonlySet<string>) => void;
}

const stored = persistedSetting<ReadonlySet<string>>({
  key: "health.ignored",
  read: (value) => {
    try {
      const list: unknown = JSON.parse(value ?? "[]");
      return new Set(Array.isArray(list) ? list.filter((m) => typeof m === "string") : []);
    } catch {
      return new Set();
    }
  },
  write: (value) => (value.size === 0 ? null : JSON.stringify([...value])),
  equals: (a, b) => a.size === b.size && [...a].every((mark) => b.has(mark)),
});

export const healthMarks: HealthMarks = { get: stored.get, set: stored.set };
