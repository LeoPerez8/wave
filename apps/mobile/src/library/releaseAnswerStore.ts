import { readReleaseAnswers, type ReleaseAnswer } from "@wave/core";

export interface AnswerStorage {
  getAllKeysAsync(): Promise<string[]>;
  getItemAsync(key: string): Promise<string | null>;
  removeItemSync(key: string): void;
}

export type StoredAnswer = { readonly key: string; readonly answer: ReleaseAnswer };

export interface ReleaseAnswerBackend {
  readonly read: (keys: readonly string[]) => Promise<readonly StoredAnswer[]>;
  readonly readOne: (key: string) => ReleaseAnswer | undefined;
  readonly readAll: () => readonly StoredAnswer[];
  readonly save: (key: string, answer: ReleaseAnswer) => void;
  readonly remove: (key: string) => void;
  readonly import: (answers: readonly StoredAnswer[]) => void;
}

const LEGACY = "releaseDates.answers";
const PREFIX = "releaseDates.answer.";
const same = (a: ReleaseAnswer | undefined, b: ReleaseAnswer) =>
  a !== undefined &&
  a.date === b.date &&
  a.source === b.source &&
  a.retryAt === b.retryAt &&
  a.version === b.version;

/** A memory snapshot over durable SQLite answers; legacy storage is only read during startup. */
export const releaseAnswerStore = (storage: AnswerStorage) => {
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
  const requireBackend = () => {
    if (!backend) throw new Error("Release answer database is not ready");
    return backend;
  };
  const read = (key: string): ReleaseAnswer | undefined => {
    if (!values.has(key)) values.set(key, requireBackend().readOne(key));
    return values.get(key);
  };
  const attach = (database: ReleaseAnswerBackend): Promise<void> => {
    backend = database;
    ready = (async () => {
      const names = await storage.getAllKeysAsync();
      const legacyNames = names.filter((name) => name === LEGACY || name.startsWith(PREFIX));
      if (legacyNames.length === 0) return;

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
      for (const { key, answer } of persisted) values.set(key, answer);
      for (const name of legacyNames) storage.removeItemSync(name);
    })();
    return ready;
  };

  const get = (): Readonly<Record<string, ReleaseAnswer>> => {
    if (current !== undefined) return current;
    const snapshot: Record<string, ReleaseAnswer> = {};
    for (const { key, answer } of requireBackend().readAll()) {
      values.set(key, answer);
      snapshot[key] = answer;
    }
    for (const [key, answer] of values) {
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
      await ready;
      if (!active() || keys.length === 0) return;
      const pending = [...new Set(keys)].filter((key) => !values.has(key));
      if (!pending.length) return;
      const found = await requireBackend().read(pending);
      if (!active()) return;
      for (const { key, answer } of found) if (!values.has(key)) values.set(key, answer);
      for (const key of pending) if (!values.has(key)) values.set(key, undefined);
    },
    put: (key: string, answer: ReleaseAnswer): void => {
      const old = read(key);
      if (same(old, answer)) return;
      requireBackend().save(key, answer);
      publish(key, answer);
    },
    remove: (key: string): void => {
      if (read(key) === undefined) return;
      requireBackend().remove(key);
      publish(key, undefined);
    },
    subscribe: (listener: (key: string) => void): (() => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};
