/**
 * One page of the DJ mood lookup (`djMoodLookup.ts`): what each of its candidate songs is saved
 * as. The requests and free turns are the worker's ports, so this runs in node tests too.
 */
import { soundProfilesByIsrc, type SoundProfile } from "@wave/core";
import type {
  DjMoodFeatureWrite,
  DjMoodLookupPage,
  DjMoodLookupSong,
} from "@wave/client/db/djMoodFeatures";

export interface DjMoodPagePorts {
  /** Whether the lookup may go on (Wave on screen, the phone online). */
  readonly enabled: () => boolean;
  /** Waits for a free turn for the lookup's [step] ("ISRCs", "search fallback"). */
  readonly turn: (step: string) => Promise<void>;
  /** The song's ISRC from the Deezer track Wave's matcher picks, or null with none. */
  readonly deezerIsrc: (song: DjMoodLookupSong) => Promise<string | null>;
  /** The song's ReccoBeats id from its search, or null with no match. */
  readonly searchFallback: (
    song: DjMoodLookupSong,
  ) => Promise<{ id: string; isrc: string | null } | null>;
  /** ReccoBeats' feature rows for [ids] (ISRCs or its own ids). */
  readonly featureRows: (ids: readonly string[]) => Promise<readonly Record<string, unknown>[]>;
  readonly now: () => number;
}

const providerCode = (value: unknown) =>
  typeof value === "string" && /^[a-z]{2}[a-z0-9]{3}\d{7}$/i.test(value)
    ? value.toUpperCase()
    : null;

const exact = (song: DjMoodLookupSong, title: unknown, artists: unknown, duration: unknown) =>
  song.title.trim() !== "" &&
  title === song.title &&
  song.artists.length > 0 &&
  Array.isArray(artists) &&
  artists.length === song.artists.length &&
  song.artists.every((name, i) => name.trim() !== "" && artists[i]?.name === name) &&
  song.durationMs !== null &&
  song.durationMs > 0 &&
  typeof duration === "number" &&
  duration > 0 &&
  Math.abs(song.durationMs - duration) <= 3000;

export const uniqueDeezerCode = (song: DjMoodLookupSong, body: unknown) => {
  const rows = (body as { data?: unknown })?.data;
  if (!Array.isArray(rows)) throw new Error("Deezer returned invalid track results");
  const matches = rows.filter(
    (row) =>
      typeof row?.duration === "number" &&
      exact(song, row.title, row.contributors ?? [row.artist], row.duration * 1000),
  );
  return matches.length === 1 ? providerCode(matches[0].isrc) : null;
};

export const uniqueFallback = (song: DjMoodLookupSong, body: unknown) => {
  const rows = (body as { content?: unknown })?.content;
  if (!Array.isArray(rows)) throw new Error("ReccoBeats returned invalid search results");
  const matches = rows.filter((row) => exact(song, row?.trackTitle, row?.artists, row?.durationMs));
  const match = matches[0];
  if (matches.length !== 1 || typeof match.id !== "string" || !match.id.trim()) return null;
  const isrc = providerCode(match.isrc);
  if (match.isrc != null && !isrc) return null;
  return { id: match.id as string, isrc };
};

/** What a page's songs are saved as, or null when the lookup stopped before it was done. */
const lookUp = async (
  page: readonly DjMoodLookupSong[],
  ports: DjMoodPagePorts,
): Promise<{
  readonly isrcs: ReadonlyMap<string, string>;
  readonly fallbackIsrcs: ReadonlyMap<string, string>;
  readonly featureByVideo: ReadonlyMap<string, SoundProfile>;
  readonly unavailable: ReadonlySet<string>;
} | null> => {
  const { enabled, turn, deezerIsrc, searchFallback, featureRows } = ports;
  const isrcs = new Map<string, string>();
  const unavailable = new Set<string>();
  for (const song of page) {
    await turn("ISRCs");
    if (!enabled()) return null;
    try {
      const isrc = await deezerIsrc(song);
      if (isrc !== null) isrcs.set(song.videoId, isrc);
    } catch {
      unavailable.add(song.videoId);
    }
  }
  const codes = [...new Set(isrcs.values())];
  // A failed feature read fails only this page's ISRC songs, not the whole pass;
  // they go on to the search fallback like a miss.
  const foundRows = await featureRows(codes).catch(() => {
    for (const song of page) if (isrcs.has(song.videoId)) unavailable.add(song.videoId);
    return [];
  });
  if (foundRows.some((row) => !row || typeof row !== "object"))
    throw new Error("Invalid ReccoBeats feature row");
  const byIsrc = soundProfilesByIsrc(foundRows);
  const featureByVideo = new Map<string, SoundProfile>();
  const misses: DjMoodLookupSong[] = [];
  for (const song of page) {
    const code = isrcs.get(song.videoId);
    const features = code === undefined ? null : (byIsrc.get(code) ?? null);
    if (features !== null) featureByVideo.set(song.videoId, features);
    else misses.push(song);
  }
  const fallbackIds = new Map<string, string>();
  const fallbackIsrcs = new Map<string, string>();
  for (const song of misses) {
    await turn("search fallback");
    if (!enabled()) return null;
    try {
      const match = await searchFallback(song);
      if (!match) continue;
      const expected = isrcs.get(song.videoId);
      if (expected && match.isrc && expected !== match.isrc) continue;
      if (match.isrc) fallbackIsrcs.set(song.videoId, match.isrc);
      fallbackIds.set(song.videoId, match.id);
    } catch {
      unavailable.add(song.videoId);
    }
  }
  const fallbackRows = await featureRows([...new Set(fallbackIds.values())]).catch(() => {
    for (const videoId of fallbackIds.keys()) unavailable.add(videoId);
    fallbackIds.clear();
    return [];
  });
  for (const [videoId, id] of fallbackIds) {
    const rows = fallbackRows.filter((row) => row.id === id);
    const row = rows[0];
    if (!row || rows.length !== 1) continue;
    const code = providerCode(row.isrc);
    const searched = fallbackIsrcs.get(videoId);
    if (row.isrc != null && !code) continue;
    if (searched && code && searched !== code) continue;
    const verified = code ?? searched;
    if (!verified || (isrcs.has(videoId) && isrcs.get(videoId) !== verified)) continue;
    const features = soundProfilesByIsrc([{ ...row, isrc: verified }]).get(verified) ?? null;
    if (features !== null) {
      featureByVideo.set(videoId, features);
      fallbackIsrcs.set(videoId, verified);
    }
  }
  if (!enabled()) return null;
  return { isrcs, fallbackIsrcs, featureByVideo, unavailable };
};

/**
 * The writes for [pending]: a match, a miss, or a failure (`DJ_MOOD_RETRY_MS`, then
 * `DJ_MOOD_MAX_FAILURES`) for each song, and a miss for each stored entry that no longer reads.
 * An answer the page can't read fails all of its songs (#1449): left unsaved, they were due
 * again on every pass the catalog started. Null when the lookup stopped before the page was done.
 */
export const djMoodPageWrites = async (
  pending: DjMoodLookupPage,
  ports: DjMoodPagePorts,
): Promise<DjMoodFeatureWrite[] | null> => {
  let found: Awaited<ReturnType<typeof lookUp>>;
  try {
    found = await lookUp(pending.songs, ports);
  } catch {
    found = {
      isrcs: new Map(),
      fallbackIsrcs: new Map(),
      featureByVideo: new Map(),
      unavailable: new Set(pending.songs.map(({ videoId }) => videoId)),
    };
  }
  if (found === null) return null;
  const { isrcs, fallbackIsrcs, featureByVideo, unavailable } = found;
  const checkedAt = ports.now();
  // A stored entry that no longer reads can't be looked up: it waits as a miss.
  return [
    ...pending.songs.map((song) =>
      unavailable.has(song.videoId) && !featureByVideo.has(song.videoId)
        ? { videoId: song.videoId, isrc: null, features: null, checkedAt, failed: true }
        : {
            videoId: song.videoId,
            isrc: isrcs.get(song.videoId) ?? fallbackIsrcs.get(song.videoId) ?? null,
            features: featureByVideo.get(song.videoId) ?? null,
            checkedAt,
          },
    ),
    ...pending.unreadable.map((videoId) => ({
      videoId,
      isrc: null,
      features: null,
      checkedAt,
    })),
  ];
};

/** Each commit updates the pending query. A stopped page needs no separate cursor. */
export const saveMoodPage = async (
  writes: readonly DjMoodFeatureWrite[],
  ports: Pick<DjMoodPagePorts, "enabled" | "turn"> & {
    save: (batch: readonly DjMoodFeatureWrite[]) => Promise<void>;
  },
): Promise<number> => {
  const size = 4;
  let saved = 0;
  while (saved < writes.length && ports.enabled()) {
    await ports.turn("save");
    if (!ports.enabled()) break;
    const batch = writes.slice(saved, saved + size);
    await ports.save(batch);
    saved += batch.length;
  }
  return saved;
};
