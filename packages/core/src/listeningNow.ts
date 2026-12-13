/**
 * Listening now (spec #2134): while a signed-in account's Public profile is on, each song that
 * starts on its phone goes to the sync service (`POST /v1/listening`), which keeps the last one
 * per account, stamped with its own clock, and serves it to the other accounts for an hour.
 * The phone decides whether it sends (`sendsListeningStarts`) and what (`listeningStart`); the
 * service checks the start with `parseListeningStart`, against the orbit summary's limits.
 */

import { isKey, isLength, isText, orbitSong, type OrbitSong } from "./orbitSummary.ts";
import { orbitSource, type PublicOrbitSeed, type PublicOrbitTrack } from "./publicOrbit.ts";
import { isFiniteNumber, isRecord } from "./storedJson.ts";

/** How long after it started a song is served to the other accounts. */
export const LISTENING_SHOWN_MS = 3_600_000;

/** A song that started on an account's phone, as any other phone can find it. */
export interface ListeningStart {
  /** Its `recordingKey`. */
  readonly recordingKey: string;
  /** Its YouTube Music video, when known. */
  readonly videoId: string | null;
  readonly title: string;
  /** Who it's credited to, as it shows. */
  readonly credit: string;
  /** Its album, or null without one. */
  readonly album: string | null;
  /** Its length, or null while it isn't known. */
  readonly durationMs: number | null;
}

/** What decides whether this phone sends its starts. */
export interface ListeningSendInput {
  readonly signedIn: boolean;
  /** The synced Public profile switch. */
  readonly publicProfile: boolean;
  /** Whether the account has seen the one-time card about Public profile. */
  readonly noticeSeen: boolean;
}

/**
 * Whether a song that starts now goes to the service: only signed in, with the profile public
 * and its card seen, as the public orbit goes (`publicOrbitStep`).
 */
export const sendsListeningStarts = (input: ListeningSendInput): boolean =>
  input.signedIn && input.publicProfile && input.noticeSeen;

/**
 * The start [seed] sends, its Library song as [track] has it (`PublicOrbitTrack`), its text cut
 * to the summary's limits so the service takes it. Null for a Library song the Library lacks or
 * hasn't keyed yet: a key made here from tags alone could name another song elsewhere.
 */
export const listeningStart = (
  seed: PublicOrbitSeed,
  track: PublicOrbitTrack | undefined,
): ListeningStart | null => {
  let tracks = new Map<number, PublicOrbitTrack>();
  if (seed.source === "library") {
    if (track === undefined || track.recordingKey === null) return null;
    tracks = new Map([[seed.song.id, track]]);
  }
  const song = orbitSong(orbitSource(seed, tracks));
  return parseListeningStart({
    recordingKey: song.recordingKey,
    videoId: song.videoId,
    title: song.title,
    credit: song.credit,
    album: song.album,
    durationMs: song.durationMs,
  });
};

/**
 * [value] as a start, or null when it isn't one or goes past the orbit summary's limits: keys
 * (the recording key, the video) of up to 1000 characters, text of up to 200. What a start
 * doesn't hold is left out. The sync service checks what a phone sends with it.
 */
export const parseListeningStart = (value: unknown): ListeningStart | null => {
  if (!isRecord(value)) return null;
  const { recordingKey, videoId, title, credit, album, durationMs } = value;
  if (!isKey(recordingKey) || !(videoId === null || isKey(videoId))) return null;
  if (!isText(title) || !isText(credit) || !(album === null || isText(album))) return null;
  if (!isLength(durationMs)) return null;
  return { recordingKey, videoId, title, credit, album, durationMs };
};

/** The earliest start the service serves at [now]: one from the last hour. */
export const listeningWindowStart = (now: number): number => now - LISTENING_SHOWN_MS;

/** An account's last start as `GET /v1/listening` serves it, stamped with the service's clock. */
export interface ListeningRow {
  readonly accountId: string;
  readonly song: ListeningStart;
  /** When it started, by the service's clock. */
  readonly startedAt: number;
}

/** `GET /v1/listening`'s answer: the other public accounts' starts, and the service's time. */
export interface ServedListening {
  /** The service's time as it answered. */
  readonly now: number;
  readonly listening: readonly ListeningRow[];
}

const parseListeningRow = (value: unknown): ListeningRow | null => {
  if (!isRecord(value)) return null;
  const { accountId, song, startedAt } = value;
  if (typeof accountId !== "string" || accountId === "" || !isFiniteNumber(startedAt)) return null;
  const start = parseListeningStart(song);
  return start === null ? null : { accountId, song: start, startedAt };
};

/**
 * [value] as `GET /v1/listening`'s answer, or null without the service's time or the list of
 * starts. A row that isn't a start is dropped, the others kept.
 */
export const parseServedListening = (value: unknown): ServedListening | null => {
  if (!isRecord(value)) return null;
  const { now, listening } = value;
  if (!isFiniteNumber(now) || !Array.isArray(listening)) return null;
  return { now, listening: listening.flatMap((row: unknown) => parseListeningRow(row) ?? []) };
};

/** What Home last read of Listening now, kept in memory only: the answer, and when (phone's clock). */
export interface KeptListening {
  readonly readAt: number;
  readonly served: ServedListening;
}

/** How often Home reads Listening now while it stays focused, and a failed read's wait. */
export const LISTENING_READ_MS = 60_000;

/** The moment Home asks whether to read Listening now (`listeningReadDue`). */
export interface ListeningReadMoment {
  /** The phone's time. */
  readonly now: number;
  /** Whether a read goes on. */
  readonly reading: boolean;
  /** After a read that failed: no repeat read before then; null otherwise. */
  readonly retryAt: number | null;
  /** Home coming into focus, or the read that repeats while it stays focused. */
  readonly why: "focus" | "repeat";
}

/**
 * Whether Home reads Listening now: never while a read goes on; otherwise always as Home comes
 * into focus. While it stays focused, with nothing kept or 60 seconds after the last read (or a
 * clock gone back), never before a failed read's [retryAt].
 */
export const listeningReadDue = (kept: KeptListening | null, at: ListeningReadMoment): boolean => {
  if (at.reading) return false;
  if (at.why === "focus") return true;
  if (at.retryAt !== null && at.now < at.retryAt) return false;
  return kept === null || kept.readAt > at.now || at.now - kept.readAt >= LISTENING_READ_MS;
};

/** How long a song whose length isn't known counts as listening: a typical song's. */
export const LISTENING_UNKNOWN_LENGTH_MS = 4 * 60_000;

/** What the line under a person's name says (`otherOrbitsShown`). */
export type ListeningLine =
  /** The song is playing: from its start until its length has passed. */
  | { readonly kind: "listening"; readonly song: OrbitSong }
  /** The song played [minutes] ago (whole minutes since its start), until an hour after it. */
  | { readonly kind: "listened"; readonly song: OrbitSong; readonly minutes: number };

/** The service's time now: its time at the read, gone on by the phone's wait since (never back). */
const serviceNow = (kept: KeptListening, now: number): number =>
  kept.served.now + Math.max(0, now - kept.readAt);

/**
 * Each account's line from [kept] at the phone's [now], by account id: an account served more
 * than once goes by its latest start, and one whose start is an hour old has none.
 */
export const listeningLines = (
  kept: KeptListening | null,
  now: number,
): ReadonlyMap<string, ListeningLine> => {
  const lines = new Map<string, ListeningLine>();
  if (kept === null) return lines;
  const at = serviceNow(kept, now);
  const latest = new Map<string, ListeningRow>();
  for (const row of kept.served.listening) {
    const before = latest.get(row.accountId);
    if (before === undefined || row.startedAt > before.startedAt) latest.set(row.accountId, row);
  }
  for (const [accountId, { song, startedAt }] of latest) {
    const since = Math.max(0, at - startedAt);
    if (since >= LISTENING_SHOWN_MS) continue;
    const shown: OrbitSong = { ...song, albumArtist: song.credit };
    const length = song.durationMs ?? LISTENING_UNKNOWN_LENGTH_MS;
    lines.set(
      accountId,
      since < length
        ? { kind: "listening", song: shown }
        : { kind: "listened", song: shown, minutes: Math.floor(since / 60_000) },
    );
  }
  return lines;
};
