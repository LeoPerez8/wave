import { BACKGROUND_WORK_LIMITS, type MagicSong, type RankedRadioSong } from "@wave/core";
import type { QueueCapture, QueueCaptureCandidate } from "@wave/client";
import { mobileTransitionFeature } from "./magicQueueTransitions.ts";

type Pools = Readonly<Record<"seed" | "liked", readonly RankedRadioSong[]>>;

// Each radio read owns its ranked arrays and profile maps. Retain that read, never query
// the live cache again when a free turn eventually visits the songs.
export function* captureCandidates(
  primary: Pools,
  fallback: Pools | undefined,
  profiles: Parameters<typeof mobileTransitionFeature>[0] | null,
): Generator<QueueCaptureCandidate> {
  for (const [priority, pools] of [primary, fallback].entries()) {
    if (!pools) continue;
    for (const pool of ["seed", "liked"] as const) {
      for (const [rank, song] of pools[pool].entries()) {
        yield {
          trackId: song.trackId,
          recordingId: song.song?.videoId ?? (song.source === "library" ? song.trackId : null),
          rank,
          score: song.score,
          pool,
          priority,
          features: (profiles && mobileTransitionFeature(profiles, song.trackId)) ?? {},
          snapshot: song,
        };
      }
    }
  }
}

type Pending = Omit<QueueCapture, "candidates"> & {
  readonly tailSearch?: Generator<void, MagicSong | undefined>;
  readonly candidates: Iterable<QueueCaptureCandidate>;
};

// Both a session's history and the ranked pools can grow to Library size.
function* arrayParts(values: Iterable<unknown>) {
  yield "[";
  let separator = "";
  for (const value of values) {
    yield separator + (JSON.stringify(value) ?? "null");
    separator = ",";
  }
  yield "]";
}

function* parts({ session, candidates, tailSearch, ...header }: Pending) {
  if (tailSearch) {
    let step = tailSearch.next();
    while (!step.done) {
      yield "";
      step = tailSearch.next();
    }
    header = { ...header, tailArtists: step.value?.artists ?? [] };
  }
  yield JSON.stringify(header).slice(0, -1) + ',"session":';
  if (session && typeof session === "object" && !Array.isArray(session)) {
    yield "{";
    let separator = "";
    for (const [key, value] of Object.entries(session)) {
      if (value === undefined) continue;
      yield separator + JSON.stringify(key) + ":";
      if (Array.isArray(value)) yield* arrayParts(value);
      else yield JSON.stringify(value);
      separator = ",";
    }
    yield "}";
  } else yield JSON.stringify(session) ?? "null";
  yield ',"candidates":';
  yield* arrayParts(candidates);
  yield "}";
}

interface CaptureDatabase {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, value: string): Promise<unknown>;
}

// Serialize all phases through one writer. SQLite joins bounded chunks and publishes only
// a whole row, so an interruption leaves the previous export intact.
export const createCaptureWriter = (
  open: () => Promise<CaptureDatabase>,
  free: () => Promise<void>,
  now = () => performance.now(),
) => {
  let db: CaptureDatabase | undefined;
  let pending = Promise.resolve();
  const save = async (row: Pending) => {
    await free();
    db ??= await open();
    await db.execAsync(`CREATE TABLE IF NOT EXISTS captures (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
      CREATE TEMP TABLE IF NOT EXISTS parts (value TEXT NOT NULL);
      DELETE FROM parts;`);
    const pieces = parts(row);
    for (;;) {
      await free();
      const end = now() + BACKGROUND_WORK_LIMITS.sliceMs;
      let chunk = "";
      let done = false;
      do {
        const piece = pieces.next();
        if (piece.done) {
          done = true;
          break;
        }
        chunk += piece.value;
      } while (chunk.length < 32768 && now() < end);
      if (chunk) await db.runAsync("INSERT INTO parts VALUES (?)", chunk);
      if (done) break;
    }
    await db.execAsync(`INSERT INTO captures(value)
      SELECT group_concat(value, '') FROM (SELECT value FROM parts ORDER BY rowid);
      DELETE FROM parts;
      DELETE FROM captures WHERE id <= (SELECT MAX(id) - 500 FROM captures);`);
  };
  return (row: Pending) => {
    pending = pending
      .then(() => save(row))
      .catch(() => {
        // A failed capture must never prevent playback or block later captures.
      });
    return pending;
  };
};
