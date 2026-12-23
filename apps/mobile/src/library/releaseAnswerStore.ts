import { readReleaseAnswers, type ReleaseAnswer } from "@wave/core";

/**
 * The answers' old key-value storage, read and cleared whole: a call or a statement per old key
 * held a weak phone's JS thread for seconds on the first start after an update (#2381, #2397).
 */
export interface AnswerStorage {
  /**
   * Up to [limit] old answer rows, the aggregate and the per-key ones, as [name, value], in name
   * order after [after] (null: from the first), in one read off the JS thread.
   */
  readLegacyAsync(
    after: string | null,
    limit: number,
  ): Promise<readonly (readonly [name: string, value: string | null])[]>;
  /** Deletes every old answer row in one statement, off the JS thread. */
  removeLegacyAsync(): Promise<void>;
}

/** The old aggregate answers' key, and the prefix of the per-key ones. */
export const LEGACY_ANSWERS = "releaseDates.answers";
export const LEGACY_ANSWER_PREFIX = "releaseDates.answer.";

export type { StoredReleaseAnswer as StoredAnswer } from "@wave/client/db/releaseDates";
import type { StoredReleaseAnswer as StoredAnswer } from "@wave/client/db/releaseDates";

export interface ReleaseAnswerBackend {
  readonly read: (keys: readonly string[]) => Promise<readonly StoredAnswer[]>;
  /** One key's stored answer, at once, by primary key on this thread. */
  readonly readNow: (key: string) => ReleaseAnswer | undefined;
  readonly migrationComplete: () => boolean;
  readonly markMigrationComplete: () => void;
  readonly save: (key: string, answer: ReleaseAnswer) => void;
  readonly remove: (key: string) => void;
  readonly import: (answers: readonly StoredAnswer[]) => void;
  /** Resolves on a free turn, between the old answers' chunks; none: at once. */
  readonly freeTurn?: () => Promise<void>;
}

/** Old answers read and parsed, or imported, in one turn. */
export const MOVE_CHUNK = 2_000;

const MIGRATION_MARKER = "\0release-answer-migration-v1";
const same = (a: ReleaseAnswer | undefined, b: ReleaseAnswer) =>
  a !== undefined &&
  a.date === b.date &&
  a.source === b.source &&
  a.retryAt === b.retryAt &&
  a.version === b.version;

/** A memory snapshot over durable SQLite answers; legacy storage is only read during startup. */
export const releaseAnswerStore = (storage: AnswerStorage) => {
  // Cache keys are Core releaseAnswerKey values and remain valid across account/Library changes:
  // answers are device-local lookup data. Update/remove replace that key. Nothing is evicted: a
  // missing key reads as a song never asked, so a limit below the Library's size made every run
  // ask the services again about the songs it dropped (#2692).
  const values = new Map<string, ReleaseAnswer | undefined>();
  let current: Record<string, ReleaseAnswer> | undefined;
  let backend: ReleaseAnswerBackend | undefined;
  let ready: Promise<void> = Promise.resolve();
  const listeners = new Set<(key: string) => void>();

  const publish = (key: string, answer: ReleaseAnswer | undefined) => {
    values.set(key, answer);
    current = undefined;
    for (const listener of listeners) listener(key);
  };
  const read = (key: string): ReleaseAnswer | undefined => values.get(key);
  /**
   * [key]'s answer, read now when it isn't loaded: for one song (a menu's label, a download's
   * tag), never for a list, which loads its keys together (`warm`).
   */
  const readOne = (key: string): ReleaseAnswer | undefined => {
    if (values.has(key) || backend === undefined) return values.get(key);
    try {
      const answer = backend.readNow(key);
      // Only a found answer is kept: while old ones are still moving in, none proves nothing.
      if (answer === undefined) return undefined;
      values.set(key, answer);
      current = undefined;
      return answer;
    } catch {
      return undefined;
    }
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
      const imported = new Map<string, ReleaseAnswer>();
      let aggregate: string | null = null;
      let found = false;
      // A page a turn: thousands of rows built into JS at once held the thread on their own.
      for (let after: string | null = null; ;) {
        const page = await storage.readLegacyAsync(after, MOVE_CHUNK);
        for (const [name, raw] of page) {
          found = true;
          if (raw === null) continue;
          if (name === LEGACY_ANSWERS) aggregate = raw;
          else if (name.startsWith(LEGACY_ANSWER_PREFIX)) {
            const answer = readReleaseAnswers(raw)[""];
            if (answer !== undefined) imported.set(name.slice(LEGACY_ANSWER_PREFIX.length), answer);
          }
        }
        if (page.length < MOVE_CHUNK) break;
        after = page[page.length - 1]![0];
        await database.freeTurn?.();
      }
      if (!found) {
        db.markMigrationComplete();
      } else {
        // The aggregate is older: a per-key answer replaces it.
        if (aggregate !== null)
          for (const [key, answer] of Object.entries(readReleaseAnswers(aggregate)))
            if (!imported.has(key)) imported.set(key, answer);
        // A statement a chunk, which commit before any old row is removed, and the marker only
        // after they are: import is conflict-safe, so a restart in between repeats without
        // overwriting newer rows. Nothing is read back: answers load on demand (`warm`), as on
        // any start.
        const entries = [...imported].map(([key, answer]) => ({ key, answer }));
        for (let from = 0; from < entries.length; from += MOVE_CHUNK) {
          await database.freeTurn?.();
          database.import(entries.slice(from, from + MOVE_CHUNK));
        }
        await storage.removeLegacyAsync();
        db.markMigrationComplete();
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
    readOne,
    /** Loads [keys]' stored answers for `read`. False when it couldn't: they aren't unanswered. */
    warm: async (
      keys: readonly string[],
      active: () => boolean,
      _turn?: () => Promise<void>,
    ): Promise<boolean> => {
      try {
        await ready;
      } catch {
        return false;
      }
      if (!active() || !backend) return false;
      const pending = [...new Set(keys)].filter((key) => !values.has(key));
      if (!pending.length) return true;
      const found = await backend.read(pending);
      if (!active()) return false;
      const byKey = new Map(found.map(({ key, answer }) => [key, answer]));
      for (const key of pending) {
        if (values.has(key)) continue;
        const answer = byKey.get(key);
        values.set(key, answer);
        if (answer !== undefined) {
          current = undefined;
          for (const listener of listeners) listener(key);
        }
      }
      return true;
    },
    put: (key: string, answer: ReleaseAnswer): void => {
      if (!backend) {
        values.set(key, answer);
        return;
      }
      const old = read(key);
      if (same(old, answer)) return;
      backend.save(key, answer);
      publish(key, answer);
    },
    remove: (key: string): void => {
      if (!backend) {
        values.set(key, undefined);
        return;
      }
      backend.remove(key);
      if (values.get(key) !== undefined) publish(key, undefined);
      else values.set(key, undefined);
    },
    subscribe: (listener: (key: string) => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};
