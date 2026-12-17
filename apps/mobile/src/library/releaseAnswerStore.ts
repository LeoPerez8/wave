import { readReleaseAnswers, type ReleaseAnswer } from "@wave/core";

export interface AnswerStorage {
  getAllKeysAsync(): Promise<string[]>;
  getItemAsync(key: string): Promise<string | null>;
  /** Deletes [keys] in one transaction: one write, not one per key. */
  removeAllSync(keys: string[]): void;
}

export type { StoredReleaseAnswer as StoredAnswer } from "@wave/client/db/releaseDates";
import type { StoredReleaseAnswer as StoredAnswer } from "@wave/client/db/releaseDates";

export interface ReleaseAnswerBackend {
  readonly read: (keys: readonly string[]) => Promise<readonly StoredAnswer[]>;
  readonly migrationComplete: () => boolean;
  readonly markMigrationComplete: () => void;
  readonly save: (key: string, answer: ReleaseAnswer) => void;
  readonly remove: (key: string) => void;
  readonly import: (answers: readonly StoredAnswer[]) => void;
}

const LEGACY = "releaseDates.answers";
const PREFIX = "releaseDates.answer.";
const MIGRATION_MARKER = "\0release-answer-migration-v1";
const MAX_MEMO = 2_000;
const same = (a: ReleaseAnswer | undefined, b: ReleaseAnswer) =>
  a !== undefined &&
  a.date === b.date &&
  a.source === b.source &&
  a.retryAt === b.retryAt &&
  a.version === b.version;

/** A memory snapshot over durable SQLite answers; legacy storage is only read during startup. */
export const releaseAnswerStore = (storage: AnswerStorage) => {
  // Cache keys are Core releaseAnswerKey values and remain valid across account/Library changes:
  // answers are device-local lookup data. Update/remove invalidate that key. This bounded LRU is
  // only a memo; playlist warming reloads misses with one batched SQLite read.
  const values = new Map<string, ReleaseAnswer | undefined>();
  let current: Record<string, ReleaseAnswer> | undefined;
  let backend: ReleaseAnswerBackend | undefined;
  let ready: Promise<void> = Promise.resolve();
  const listeners = new Set<(key: string) => void>();

  const publish = (key: string, answer: ReleaseAnswer | undefined) => {
    remember(key, answer);
    current = undefined;
    for (const listener of listeners) listener(key);
  };
  const remember = (key: string, answer: ReleaseAnswer | undefined) => {
    values.delete(key);
    values.set(key, answer);
    while (values.size > MAX_MEMO) values.delete(values.keys().next().value!);
  };
  const read = (key: string): ReleaseAnswer | undefined => {
    const answer = values.get(key);
    if (values.has(key)) remember(key, answer);
    return answer;
  };
  const attach = (database: ReleaseAnswerBackend): Promise<void> => {
    backend = database;
    ready = (async () => {
      const db = database;
      if (db.migrationComplete()) {
        for (const [key, answer] of values) {
          if (key === MIGRATION_MARKER) continue;
          if (answer === undefined) db.remove(key);
          else db.save(key, answer);
        }
        return;
      }
      const names = await storage.getAllKeysAsync();
      const legacyNames = names.filter((name) => name === LEGACY || name.startsWith(PREFIX));
      if (legacyNames.length === 0) {
        db.markMigrationComplete();
      } else {
        const imported = new Map<string, ReleaseAnswer>();
        const aggregate = await storage.getItemAsync(LEGACY);
        if (aggregate !== null) {
          for (const [key, answer] of Object.entries(readReleaseAnswers(aggregate)))
            imported.set(key, answer);
        }
        const perKeyNames = legacyNames.filter((name) => name.startsWith(PREFIX));
        const rawEntries = await Promise.all(
          perKeyNames.map(async (name) => [name, await storage.getItemAsync(name)] as const),
        );
        for (const [name, raw] of rawEntries) {
          if (raw === null) continue;
          const key = name.slice(PREFIX.length);
          const answer = readReleaseAnswers(raw)[""];
          if (answer !== undefined) imported.set(key, answer);
        }

        const entries = [...imported].map(([key, answer]) => ({ key, answer }));
        // The transaction commits before any old key is removed. Import is conflict-safe, so a
        // restart after commit but during cleanup repeats without overwriting newer SQLite rows.
        database.import(entries);
        const persisted = entries.length ? await database.read(entries.map(({ key }) => key)) : [];
        // If readback fails, leave the marker unset and old keys untouched; next launch retries.
        db.markMigrationComplete();
        for (const { key, answer } of persisted) remember(key, answer);
        // One transaction: a delete per key, each its own SQLite write, held the JS thread 12 s
        // on a phone's first start with its old keys (#2381).
        storage.removeAllSync(legacyNames);
      }
      for (const [key, answer] of values) {
        if (key === MIGRATION_MARKER) continue;
        if (answer === undefined) database.remove(key);
        else database.save(key, answer);
      }
    })().catch((error) => {
      backend = undefined;
      throw error;
    });
    return ready;
  };

  const get = (): Readonly<Record<string, ReleaseAnswer>> => {
    if (current !== undefined) return current;
    const snapshot: Record<string, ReleaseAnswer> = {};
    for (const [key, answer] of values) {
      if (key === MIGRATION_MARKER) continue;
      if (answer === undefined) delete snapshot[key];
      else snapshot[key] = answer;
    }
    current = snapshot;
    return current;
  };

  return {
    attach,
    get,
    read,
    peek: (key: string) => values.get(key),
    warm: async (keys: readonly string[], active: () => boolean, _turn?: () => Promise<void>) => {
      try {
        await ready;
      } catch {
        return;
      }
      if (!active() || keys.length === 0 || !backend) return;
      const pending = [...new Set(keys)].filter((key) => !values.has(key));
      if (!pending.length) return;
      const found = await backend.read(pending);
      if (!active()) return;
      const byKey = new Map(found.map(({ key, answer }) => [key, answer]));
      for (const key of pending) {
        if (values.has(key)) continue;
        const answer = byKey.get(key);
        remember(key, answer);
        if (answer !== undefined) {
          current = undefined;
          for (const listener of listeners) listener(key);
        }
      }
    },
    put: (key: string, answer: ReleaseAnswer): void => {
      if (!backend) {
        remember(key, answer);
        return;
      }
      const old = read(key);
      if (same(old, answer)) return;
      backend.save(key, answer);
      publish(key, answer);
    },
    remove: (key: string): void => {
      if (!backend) {
        remember(key, undefined);
        return;
      }
      backend.remove(key);
      if (values.get(key) !== undefined) publish(key, undefined);
      else remember(key, undefined);
    },
    subscribe: (listener: (key: string) => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};
