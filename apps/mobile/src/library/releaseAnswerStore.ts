import { readReleaseAnswers, type ReleaseAnswer } from "@wave/core";

interface AnswerStorage {
  getItemSync(key: string): string | null;
  getAllKeysSync(): string[];
  getAllKeysAsync(): Promise<string[]>;
  getItemAsync(key: string): Promise<string | null>;
  setItemSync(key: string, value: string): void;
  removeItemSync(key: string): void;
}

const LEGACY = "releaseDates.answers";
const PREFIX = "releaseDates.answer.";

/** Each answer is durable before it is published, without rewriting its neighbours. */
export const releaseAnswerStore = (storage: AnswerStorage) => {
  // A lookup does not require a snapshot. Cache misses too, until the store changes that key.
  const values = new Map<string, ReleaseAnswer | undefined>();
  // Once enumerated, absence from the directory proves a miss without one entry per song.
  // All later writes and removals are authoritative in values.
  let directory: Set<string> | undefined;
  let migrated = false;
  let loaded = false;
  let current: Record<string, ReleaseAnswer> | undefined;
  const listeners = new Set<(key: string) => void>();
  const write = (key: string, answer: ReleaseAnswer) =>
    storage.setItemSync(PREFIX + key, JSON.stringify({ "": answer }));
  const migrate = () => {
    if (migrated) return;
    const legacy = storage.getItemSync(LEGACY);
    if (legacy !== null) {
      const answers = readReleaseAnswers(legacy);
      for (const [key, answer] of Object.entries(answers)) write(key, answer);
      // Remove last so that interrupted migrations can safely replay.
      storage.removeItemSync(LEGACY);
      for (const [key, answer] of Object.entries(answers)) values.set(key, answer);
    }
    migrated = true;
  };
  const read = (key: string) => {
    migrate();
    if (!loaded && !values.has(key)) {
      if (directory && !directory.has(key)) return undefined;
      const raw = storage.getItemSync(PREFIX + key);
      directory?.delete(key);
      values.set(key, raw === null ? undefined : readReleaseAnswers(raw)[""]);
    }
    return values.get(key);
  };
  // Playlist renders read memory only. A concurrent lookup, write or removal wins over a late read.
  const warm = async (
    keys: readonly string[],
    active: () => boolean,
    turn: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 0)),
  ) => {
    if (loaded || !active() || keys.length === 0) return;
    if (!migrated) {
      const legacy = await storage.getItemAsync(LEGACY);
      if (!active()) return;
      if (legacy !== null) migrate();
      else migrated = true;
    }
    if (!directory && keys.length > 64) {
      const names = await storage.getAllKeysAsync();
      const stored = new Set<string>();
      for (let i = 0; i < names.length; i++) {
        if (i && i % 512 === 0) await turn();
        if (!active() || loaded) return;
        const name = names[i]!;
        if (name.startsWith(PREFIX)) stored.add(name.slice(PREFIX.length));
      }
      directory ??= stored;
    }
    for (let i = 0; i < keys.length;) {
      if (i) await turn();
      if (!active() || loaded) return;
      const pending = new Set<string>();
      const end = Math.min(i + 512, keys.length);
      while (i < end && pending.size < 32) {
        const key = keys[i++]!;
        if (!values.has(key) && (!directory || directory.has(key))) pending.add(key);
      }
      await Promise.all(
        [...pending].map(async (key) => {
          const raw = await storage.getItemAsync(PREFIX + key);
          if (!values.has(key) && !loaded) {
            values.set(key, raw === null ? undefined : readReleaseAnswers(raw)[""]);
            directory?.delete(key);
          }
        }),
      );
    }
  };
  const get = (): Readonly<Record<string, ReleaseAnswer>> => {
    if (current !== undefined) return current;
    migrate();
    if (!loaded) {
      for (const name of storage.getAllKeysSync()) {
        if (name.startsWith(PREFIX)) read(name.slice(PREFIX.length));
      }
      loaded = true;
      directory = undefined;
    }
    const snapshot: Record<string, ReleaseAnswer> = {};
    for (const [key, answer] of values) if (answer !== undefined) snapshot[key] = answer;
    current = snapshot;
    return current;
  };
  const publish = (key: string, answer: ReleaseAnswer | undefined) => {
    values.set(key, answer);
    current = undefined;
    for (const listener of listeners) listener(key);
  };
  return {
    get,
    read,
    peek: (key: string) => values.get(key),
    warm,
    put: (key: string, answer: ReleaseAnswer): void => {
      const old = read(key);
      if (
        old &&
        old.date === answer.date &&
        old.source === answer.source &&
        old.retryAt === answer.retryAt &&
        old.version === answer.version
      )
        return;
      write(key, answer);
      publish(key, answer);
    },
    remove: (key: string): void => {
      if (read(key) === undefined) return;
      storage.removeItemSync(PREFIX + key);
      publish(key, undefined);
    },
    subscribe: (listener: (key: string) => void): (() => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
};
