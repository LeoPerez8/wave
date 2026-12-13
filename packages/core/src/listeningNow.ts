/**
 * Listening now (spec #2134): while a signed-in account's Public profile is on, each song that
 * starts on its phone goes to the sync service (`POST /v1/listening`), which keeps the last one
 * per account, stamped with its own clock, and serves it to the other accounts for an hour.
 * The phone decides whether it sends (`sendsListeningStarts`) and what (`listeningStart`); the
 * service checks the start with `parseListeningStart`, against the orbit summary's limits.
 */

import { isKey, isLength, isText, orbitSong } from "./orbitSummary.ts";
import { orbitSource, type PublicOrbitSeed, type PublicOrbitTrack } from "./publicOrbit.ts";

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
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const { recordingKey, videoId, title, credit, album, durationMs } = value as Readonly<
    Record<string, unknown>
  >;
  if (!isKey(recordingKey) || !(videoId === null || isKey(videoId))) return null;
  if (!isText(title) || !isText(credit) || !(album === null || isText(album))) return null;
  if (!isLength(durationMs)) return null;
  return { recordingKey, videoId, title, credit, album, durationMs };
};

/** The earliest start the service serves at [now]: one from the last hour. */
export const listeningWindowStart = (now: number): number => now - LISTENING_SHOWN_MS;
