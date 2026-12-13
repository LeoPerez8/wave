import { parseTrackId, type LibraryChange } from "@wave/core";
import type { TrackDetails } from "@wave/client";

/** Default maximum cached Library tracks kept for instant open and Next/Previous returns. */
const DEFAULT_LIMIT = 32;

export interface TrackDetailsCachePorts {
  readonly currentTrackId: () => string | null;
  readonly subscribeQueue: (listener: () => void) => () => void;
  readonly read: (libraryId: number) => Promise<TrackDetails | null>;
  readonly onLibraryChange?: (listener: (change: LibraryChange) => void) => () => void;
  readonly active?: {
    readonly get: () => boolean;
    readonly subscribe: (listener: () => void) => () => void;
  };
  readonly limit?: number;
}

export interface TrackDetailsCache {
  readonly start: () => () => void;
  readonly get: (trackId: string | null) => TrackDetails | null;
  readonly ensure: (trackId: string | null) => void;
  readonly subscribe: (listener: () => void) => () => void;
}

const libraryIdOf = (trackId: string | null): number | null => {
  if (trackId === null) return null;
  const parsed = parseTrackId(trackId);
  return parsed?.kind === "library" ? parsed.id : null;
};

/**
 * Keeps the playing Library track's `TrackDetails` (album/artist links and artwork palette)
 * warm outside React (#1547). While Now Playing is closed, a song change reads the 1-row
 * `trackDetails` query off the JS thread without rendering the sheet; opening then reads
 * `details` and `palette` synchronously in its first commit.
 */
export const createTrackDetailsCache = (ports: TrackDetailsCachePorts): TrackDetailsCache => {
  const limit = Math.max(1, ports.limit ?? DEFAULT_LIMIT);
  const cached = new Map<number, TrackDetails | null>();
  const inFlight = new Map<number, number>();
  const listeners = new Set<() => void>();
  let generation = 0;
  let starters = 0;
  let stopQueue: (() => void) | null = null;
  let stopActive: (() => void) | null = null;
  let stopLibrary: (() => void) | null = null;

  const emit = (): void => {
    for (const listener of listeners) listener();
  };

  const remember = (id: number, value: TrackDetails | null): void => {
    // Refresh recency for LRU eviction.
    cached.delete(id);
    cached.set(id, value);
    while (cached.size > limit) {
      const oldest = cached.keys().next().value;
      if (oldest === undefined) break;
      cached.delete(oldest);
    }
  };

  const load = (id: number): void => {
    if (cached.has(id) || inFlight.has(id)) return;
    const readGen = ++generation;
    inFlight.set(id, readGen);
    ports
      .read(id)
      .then((result) => {
        if (inFlight.get(id) !== readGen) return;
        inFlight.delete(id);
        remember(id, result);
        emit();
      })
      .catch(() => {
        if (inFlight.get(id) === readGen) inFlight.delete(id);
      });
  };

  const followCurrent = (): void => {
    if (ports.active !== undefined && !ports.active.get()) return;
    const id = libraryIdOf(ports.currentTrackId());
    if (id !== null) load(id);
  };

  const invalidate = (change: LibraryChange): void => {
    if (change.kind !== "tracks") return;
    let changed = false;
    if (change.ids === undefined) {
      changed = cached.size > 0;
      cached.clear();
      inFlight.clear();
      generation++;
    } else {
      for (const id of change.ids) {
        if (cached.delete(id)) changed = true;
        if (inFlight.delete(id)) generation++;
      }
    }
    if (changed) emit();
    followCurrent();
  };

  return {
    start(): () => void {
      starters++;
      if (starters === 1) {
        stopQueue = ports.subscribeQueue(followCurrent);
        stopActive = ports.active?.subscribe(followCurrent) ?? null;
        stopLibrary = ports.onLibraryChange?.(invalidate) ?? null;
        followCurrent();
      }
      let stopped = false;
      return () => {
        if (stopped) return;
        stopped = true;
        starters--;
        if (starters === 0) {
          stopQueue?.();
          stopActive?.();
          stopLibrary?.();
          stopQueue = null;
          stopActive = null;
          stopLibrary = null;
        }
      };
    },
    get(trackId: string | null): TrackDetails | null {
      const id = libraryIdOf(trackId);
      return id === null ? null : (cached.get(id) ?? null);
    },
    ensure(trackId: string | null): void {
      const id = libraryIdOf(trackId);
      if (id !== null) load(id);
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
};
