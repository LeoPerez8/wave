/**
 * How long song rows wait for their covers (#2891), for the app log: log text, so it stays English
 * and outside the untranslated-text check.
 */

/** Where the image view found a cover: expo-image's name for it. "none" is its first read. */
export type CoverCache = "memory" | "disk" | "none";

/** One row's cover, from when React drew the row with it until it shows or the row leaves it. */
export interface CoverLoad {
  /** The image view began to load it. */
  readonly started: () => void;
  /** It shows, from [address]. */
  readonly loaded: (address: string, cache: CoverCache) => void;
  /** Its address gave no picture. */
  readonly failed: () => void;
  /** The row left the list or went to another song. Nothing once the cover showed. */
  readonly left: () => void;
}

interface Waits {
  /** Until the view began, and from there until the cover showed. */
  readonly start: number[];
  readonly load: number[];
}

/** Past this a wait shows as a grey square. */
const SEEN_MS = 100;
/** Waits kept per line; the log is written each time Wave leaves the screen. */
const KEPT = 20_000;

// not UI text: the app log's line
const place = (address: string, cache: CoverCache): string =>
  cache === "memory"
    ? "from memory"
    : cache === "disk"
      ? "from the image cache"
      : /^https?:/i.test(address)
        ? "from the network"
        : "from their files";

const at = (sorted: readonly number[], share: number): number =>
  Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0);
const spread = (values: readonly number[]): string => {
  const sorted = [...values].sort((a, b) => a - b);
  return `${at(sorted, 0.5)}/${at(sorted, 0.9)}/${at(sorted, 1)}`;
};

/**
 * Collects the waits of song rows' covers and writes one line per screen on `flush`. Never a
 * song or an address, only where covers came from. Both events reach JS through its own queue:
 * a long wait to start is JS or the row's mount, a long load is the picture itself.
 */
export const createCoverLoads = (ports: {
  readonly now: () => number;
  readonly route: () => string;
  readonly write: (line: string) => void;
}) => {
  interface Screen {
    readonly places: Map<string, Waits>;
    readonly left: number[];
    failed: number;
  }
  const screens = new Map<string, Screen>();
  const screenAt = (route: string): Screen => {
    const known = screens.get(route);
    if (known !== undefined) return known;
    const screen: Screen = { places: new Map(), left: [], failed: 0 };
    screens.set(route, screen);
    return screen;
  };
  const keep = (values: number[], value: number): void => {
    if (values.length < KEPT) values.push(value);
  };
  return {
    asked: (): CoverLoad => {
      const route = ports.route();
      const from = ports.now();
      let began: number | undefined;
      let open = true;
      return {
        started: () => {
          began ??= ports.now();
        },
        loaded: (address, cache) => {
          if (!open) return;
          open = false;
          const now = ports.now();
          const { places } = screenAt(route);
          const name = place(address, cache);
          let waits = places.get(name);
          if (waits === undefined) places.set(name, (waits = { start: [], load: [] }));
          keep(waits.start, (began ?? now) - from);
          keep(waits.load, now - (began ?? now));
        },
        failed: () => {
          if (!open) return;
          open = false;
          screenAt(route).failed += 1;
        },
        left: () => {
          if (!open) return;
          open = false;
          keep(screenAt(route).left, ports.now() - from);
        },
      };
    },
    flush: (): void => {
      for (const [route, { places, left, failed }] of screens) {
        const parts = [...places].map(([name, { start, load }]) => {
          const late = start.filter((wait, index) => wait + (load[index] ?? 0) > SEEN_MS).length;
          // not UI text: the app log's line
          return `${start.length} ${name} (start ${spread(start)} ms, load ${spread(load)} ms, ${late} over ${SEEN_MS} ms)`;
        });
        if (left.length > 0)
          parts.push(`${left.length} rows left first (after ${spread(left)} ms)`);
        if (failed > 0) parts.push(`${failed} failed`);
        ports.write(`Song covers on ${route}, p50/p90/max: ${parts.join("; ")}`);
      }
      screens.clear();
    },
  };
};
