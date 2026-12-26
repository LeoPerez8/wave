/**
 * Keeps the songs a Magic Queue introduced until their days are over, then
 * writes what came of each to the app log (docs/spec.md, App log, Magic Queue
 * discoveries; Core's `magicDiscoveryLine`).
 */
import {
  magicDiscoveryDue,
  magicDiscoveryLine,
  parseMagicDiscoveries,
  withMagicDiscovery,
  type LogLevel,
  type MagicDiscovery,
  type MagicDiscoveryAfter,
} from "@wave/core";

/** Where the discoveries wait. They stay on this phone. */
const WAITING_KEY = "playback.magicDiscoveries";
/** When the plays started that opened a Magic Queue the listener started from their song. */
const CHOSEN_KEY = "playback.magicDiscoveries.chosen";

const parseTimes = (stored: string | null): readonly number[] => {
  const value: unknown = stored === null ? [] : JSON.parse(stored);
  return Array.isArray(value) ? value.filter((at) => typeof at === "number") : [];
};

/** The part of the key-value store the play log keeps its own in. */
export interface LogStorage {
  readonly getItemSync: (key: string) => string | null;
  readonly setItemSync: (key: string, value: string) => void;
}

/** Every step waits for a [turn] off the tap path, and for the one before. */
export const createMagicDiscoveries = ({
  storage,
  after,
  turn,
  now,
  log,
}: {
  readonly storage: LogStorage;
  /** What came of a song, null when the Library no longer knows it. */
  readonly after: (
    found: MagicDiscovery,
    chosen: ReadonlySet<number>,
  ) => Promise<MagicDiscoveryAfter | null>;
  readonly turn: () => Promise<void>;
  readonly now: () => number;
  readonly log: (level: LogLevel, message: string) => void;
}) => {
  /** Read once: this is the only writer, so a play that ends with nothing due reads nothing. */
  let kept: { waiting: readonly MagicDiscovery[]; chosen: readonly number[] } | null = null;
  const read = () => {
    if (kept !== null) return kept;
    let chosen: readonly number[] = [];
    try {
      chosen = parseTimes(storage.getItemSync(CHOSEN_KEY));
    } catch {
      // They only mark plays; the discoveries still have their lines.
    }
    kept = { waiting: parseMagicDiscoveries(storage.getItemSync(WAITING_KEY)), chosen };
    return kept;
  };
  const save = (waiting: readonly MagicDiscovery[], chosen: readonly number[]): void => {
    // A play before every song that waits says nothing of them.
    const since = Math.min(...waiting.map(({ startedAt }) => startedAt));
    const marks = chosen.filter((at) => at > since);
    storage.setItemSync(WAITING_KEY, JSON.stringify(waiting));
    storage.setItemSync(CHOSEN_KEY, JSON.stringify(marks));
    kept = { waiting, chosen: marks };
  };

  let last = Promise.resolve();
  const next = (step: () => void | Promise<void>): Promise<void> => {
    last = last
      .then(turn)
      .then(step)
      .catch(() => {
        // Keeping them is best effort: a step that failed leaves what was saved.
      });
    return last;
  };

  return {
    add: (found: MagicDiscovery): Promise<void> =>
      next(() => {
        const { waiting, chosen } = read();
        save(withMagicDiscovery(waiting, found), chosen);
      }),
    /** The play that started [at] opened a Magic Queue the listener started from its song. */
    chose: (at: number): Promise<void> =>
      next(() => {
        const { waiting, chosen } = read();
        if (waiting.length > 0) save(waiting, [...chosen, at]);
      }),
    /** Writes the lines of the songs whose days are over. */
    settle: (): Promise<void> =>
      next(async () => {
        for (const found of read().waiting.filter((one) => magicDiscoveryDue(one, now()))) {
          let came: MagicDiscoveryAfter | null;
          try {
            came = await after(found, new Set(read().chosen));
          } catch {
            // It stays for the next time.
            continue;
          }
          // Out before its line, so none is told twice.
          const { waiting, chosen } = read();
          save(
            waiting.filter((one) => one !== found),
            chosen,
          );
          if (came !== null) log("info", magicDiscoveryLine(found, came));
        }
      }),
  };
};
