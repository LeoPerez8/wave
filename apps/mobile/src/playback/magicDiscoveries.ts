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
const KEY = "playback.magicDiscoveries";

export const createMagicDiscoveries = ({
  storage,
  after,
  now,
  log,
}: {
  readonly storage: {
    readonly getItemSync: (key: string) => string | null;
    readonly setItemSync: (key: string, value: string) => void;
  };
  /** What came of a song, null when the Library no longer knows it; read off the tap path. */
  readonly after: (found: MagicDiscovery) => Promise<MagicDiscoveryAfter | null>;
  readonly now: () => number;
  readonly log: (level: LogLevel, message: string) => void;
}) => {
  const read = (): readonly MagicDiscovery[] => {
    try {
      return parseMagicDiscoveries(storage.getItemSync(KEY));
    } catch {
      return [];
    }
  };
  const save = (waiting: readonly MagicDiscovery[]): boolean => {
    try {
      storage.setItemSync(KEY, JSON.stringify(waiting));
      return true;
    } catch {
      return false;
    }
  };

  let settling: Promise<void> | null = null;
  const settleDue = async (): Promise<void> => {
    for (const found of read().filter((waiting) => magicDiscoveryDue(waiting, now()))) {
      let came: MagicDiscoveryAfter | null;
      try {
        came = await after(found);
      } catch {
        // It stays for the next time.
        continue;
      }
      // Read again: a song may have been discovered meanwhile. Out first, so none is told twice.
      const left = read().filter(
        ({ trackId, startedAt }) => trackId !== found.trackId || startedAt !== found.startedAt,
      );
      if (save(left) && came !== null) log("info", magicDiscoveryLine(found, came));
    }
  };

  return {
    add: (found: MagicDiscovery): void => {
      save(withMagicDiscovery(read(), found));
    },
    /** Writes the lines of the songs whose days are over; one pass at a time. */
    settle: (): Promise<void> => {
      settling ??= settleDue().finally(() => {
        settling = null;
      });
      return settling;
    },
  };
};
