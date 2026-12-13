/**
 * Public profile (docs/spec.md, spec #1965): while it's on, the phone sends
 * its account's orbit summary (`orbitSummary`) to the sync service, which
 * hands it to other accounts. `publicOrbitStep` decides when it sends,
 * removes or waits; the app only builds the summary when asked and makes the
 * call it names.
 */

import { UNKNOWN_ALBUM } from "./library.ts";
import {
  orbitSummary,
  type OrbitLibrarySong,
  type OrbitSongSource,
  type OrbitSummary,
} from "./orbitSummary.ts";
import type { TasteProfile } from "./tasteProfile.ts";
import { joinArtists, parseTrackId, type YtSong } from "./ytMusic.ts";

/** The synced Public profile switch: on unless the owner turned it off. */
export const PUBLIC_PROFILE_SETTING = "settings.publicProfile";

/** Synced: whether the account saw the one-time card about Public profile. */
export const PUBLIC_PROFILE_NOTICE_SEEN_SETTING = "settings.publicProfileNoticeSeen";

export const readPublicProfile = (stored: string | null | undefined): boolean => stored !== "off";

export const writePublicProfile = (on: boolean): string | null => (on ? null : "off");

export const readPublicProfileNoticeSeen = (stored: string | null | undefined): boolean =>
  stored === "seen";

export const writePublicProfileNoticeSeen = (seen: boolean): string | null =>
  seen ? "seen" : null;

/** What this phone last did with the account's public orbit, kept until it does something else. */
export type PublicOrbitSent =
  /** It sent a summary at [at]; [fingerprint] tells it from another. */
  | { readonly kind: "put"; readonly at: number; readonly fingerprint: string }
  /** The service refused the summary it sent at [at]: none counts as sent, and the next waits the hour. */
  | { readonly kind: "refused"; readonly at: number }
  /** It took the summary off the service. */
  | { readonly kind: "removed" };

export interface PublicOrbitInput {
  readonly signedIn: boolean;
  /** The synced Public profile switch. */
  readonly publicProfile: boolean;
  /** Whether the account has seen the one-time card about Public profile. */
  readonly noticeSeen: boolean;
  /** What this phone last did for the account, or null when it never did anything. */
  readonly sent: PublicOrbitSent | null;
  /** Whether plays, stars or dislikes may have moved the summary since this phone last built one. */
  readonly changed: boolean;
  readonly now: number;
  /** The summary just built (null: the account has no orbit); absent while not built. */
  readonly summary?: OrbitSummary | null;
}

/** What the phone does next with the account's public orbit. */
export type PublicOrbitStep =
  | { readonly kind: "wait" }
  /** Build the summary (`orbitSummary`) and ask again with it. */
  | { readonly kind: "build" }
  /** `PUT /v1/orbit` with [summary]; once it's done, keep [sent]. */
  | {
      readonly kind: "put";
      readonly summary: OrbitSummary;
      readonly sent: Extract<PublicOrbitSent, { readonly kind: "put" }>;
    }
  /** `DELETE /v1/orbit`; once it's done, keep [sent]. */
  | { readonly kind: "remove"; readonly sent: PublicOrbitSent };

/** One 32-bit FNV-1a round over [text] from [seed]. */
const fnv = (text: string, seed: number): number => {
  let hash = seed;
  for (let at = 0; at < text.length; at++) {
    hash ^= text.charCodeAt(at);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

/** What tells [summary] from another, whenever it was built. */
const fingerprint = (summary: OrbitSummary): string => {
  const { at: _at, ...content } = summary;
  const text = JSON.stringify(content);
  return [0x811c9dc5, 0x5bd1e995].map((seed) => fnv(text, seed).toString(16)).join("");
};

/** The shortest time between two summaries sent for an account. */
const HOUR = 3_600_000;

const WAIT: PublicOrbitStep = { kind: "wait" };

const REMOVE: PublicOrbitStep = { kind: "remove", sent: { kind: "removed" } };

export const publicOrbitStep = (input: PublicOrbitInput): PublicOrbitStep => {
  const { summary, sent } = input;
  // Nobody is public without knowing: nothing goes out before the card is seen.
  if (!input.signedIn || !input.noticeSeen) return WAIT;
  // Going private takes the summary off at once, whatever the hour.
  if (!input.publicProfile) return sent?.kind === "removed" ? WAIT : REMOVE;
  const tried = sent?.kind === "put" || sent?.kind === "refused";
  if (tried && input.now >= sent.at && input.now - sent.at < HOUR) return WAIT;
  // After a refusal the summary is tried again, moved or not.
  if (summary === undefined) {
    return sent !== null && sent.kind !== "refused" && !input.changed ? WAIT : { kind: "build" };
  }
  if (summary === null) return sent?.kind === "removed" ? WAIT : REMOVE;
  const print = fingerprint(summary);
  if (sent?.kind === "put" && sent.fingerprint === print) return WAIT;
  return { kind: "put", summary, sent: { kind: "put", at: input.now, fingerprint: print } };
};

/**
 * What the phone keeps once [step]'s call answered: a summary the service took is sent; one it
 * refused counts for the hour but not as sent, so it goes out again after it. A removal counts
 * as done either way (another would be refused the same).
 */
export const publicOrbitSentAfter = (
  step: Extract<PublicOrbitStep, { readonly kind: "put" | "remove" }>,
  outcome: "done" | "refused",
): PublicOrbitSent =>
  step.kind === "put" && outcome === "refused" ? { kind: "refused", at: step.sent.at } : step.sent;

/** An In your orbit song as the phone reads it: a Library song, or a streamed one. */
export type PublicOrbitSeed =
  | {
      readonly source: "library";
      readonly song: {
        readonly id: number;
        readonly title: string;
        /** The credit as written. */
        readonly artist: string;
        readonly album: string;
        /** Null while it isn't known. */
        readonly durationMs: number | null;
        readonly discNumber: number | null;
        readonly trackNumber: number | null;
      };
    }
  | {
      readonly source: "stream";
      readonly song: Pick<YtSong, "videoId" | "title" | "artists" | "album" | "durationMs">;
    };

/** What the phone builds its public summary from (`publicOrbitSummary`). */
export interface PublicOrbitSources {
  /** When it's built (epoch ms). */
  readonly at: number;
  /** In your orbit's songs, in order. */
  readonly orbit: readonly PublicOrbitSeed[];
  /** The account's taste profile, by queue track id. */
  readonly taste: TasteProfile;
  /** The account's dislikes, by dislike key. */
  readonly dislikes: readonly { readonly key: string; readonly dislikedAt: number }[];
}

/** A Library song as the public summary names it: its stored recording key, video and album artist. */
export interface PublicOrbitTrack {
  /** Null while the Library hasn't keyed it yet. */
  readonly recordingKey: string | null;
  readonly videoId: string | null;
  readonly albumArtist: string;
}

/** The Library ids [sources] name, each once: what `publicOrbitSummary` needs read. */
export const publicOrbitTrackIds = (sources: Omit<PublicOrbitSources, "at">): number[] => {
  const ids = new Set<number>();
  for (const seed of sources.orbit) if (seed.source === "library") ids.add(seed.song.id);
  for (const key of [...sources.taste.songs.keys(), ...sources.dislikes.map((d) => d.key)]) {
    const ref = parseTrackId(key);
    if (ref?.kind === "library") ids.add(ref.id);
  }
  return [...ids];
};

/** [seed] as `orbitSummary` takes a song, its Library song as [tracks] has it. */
export const orbitSource = (
  seed: PublicOrbitSeed,
  tracks: ReadonlyMap<number, PublicOrbitTrack>,
): OrbitSongSource => {
  if (seed.source === "stream") {
    // As a download tags it: the artists as one credit, on no disc or track.
    const credit = joinArtists(seed.song.artists);
    return {
      videoId: seed.song.videoId,
      title: seed.song.title,
      credit,
      album: seed.song.album,
      albumArtist: credit,
      discNumber: null,
      trackNumber: null,
      durationMs: seed.song.durationMs,
    };
  }
  const { song } = seed;
  const track = tracks.get(song.id);
  const stored = track?.recordingKey ?? null;
  return {
    ...(stored === null ? {} : { recordingKey: stored }),
    videoId: track?.videoId ?? null,
    title: song.title,
    credit: song.artist,
    album: song.album === "" || song.album === UNKNOWN_ALBUM ? null : song.album,
    albumArtist: track === undefined || track.albumArtist === "" ? song.artist : track.albumArtist,
    discNumber: song.discNumber,
    trackNumber: song.trackNumber,
    durationMs: song.durationMs,
  };
};

/**
 * The summary the account shares (`orbitSummary`) from [sources], its Library
 * songs as [tracks] has them (read for `publicOrbitTrackIds`); null without an orbit.
 */
export const publicOrbitSummary = (
  sources: PublicOrbitSources,
  tracks: ReadonlyMap<number, PublicOrbitTrack>,
): OrbitSummary | null =>
  orbitSummary({
    at: sources.at,
    orbit: sources.orbit.map((seed) => orbitSource(seed, tracks)),
    taste: sources.taste,
    dislikes: sources.dislikes,
    librarySong: (trackId): OrbitLibrarySong | undefined => {
      const ref = parseTrackId(trackId);
      const track = ref?.kind === "library" ? tracks.get(ref.id) : undefined;
      const stored = track?.recordingKey ?? null;
      return track === undefined || stored === null
        ? undefined
        : { recordingKey: stored, videoId: track.videoId };
    },
  });
