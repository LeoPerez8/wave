/**
 * Whether a song a Magic Queue introduced lasted (docs/spec.md, App log, Magic
 * Queue discoveries): seven days after the listener first heard one to the
 * end, the app log says what they did with it since. It never names the song.
 */
import { GENRE_FITS, type GenreFit } from "./genreFit.ts";
import { MAGIC_STARTS, type MagicSession } from "./magicQueue.ts";
import { playsIn, type MagicPlay } from "./magicPlayReport.ts";
import type { PlayContext, PlayEvent } from "./playEvents.ts";
import { isMixContext, SONG_PLAY_CONTEXT } from "./recentlyPlayed.ts";

/** How long after a discovery the log says what came of it. */
export const MAGIC_DISCOVERY_MS = 7 * 24 * 60 * 60 * 1000;

/** The most discoveries kept waiting: past it the oldest leave with no line. */
const MAX_WAITING = 500;

/** A recommendation new to the listener and heard to the end, waiting for its line. */
export interface MagicDiscovery {
  readonly trackId: string;
  /** When the play that discovered it started. */
  readonly startedAt: number;
  readonly start: MagicPlay["start"];
  readonly source: MagicPlay["source"];
  readonly fit: GenreFit;
}

/** What the listener did with a song in the days after discovering it. */
export interface MagicDiscoveryAfter {
  /** Played it again by their own choice (`playedByChoice`). */
  readonly again: boolean;
  readonly favorite: boolean;
  readonly playlist: boolean;
  readonly download: boolean;
  readonly disliked: boolean;
}

export type MagicDiscoveryReport = Pick<MagicDiscovery, "start" | "source" | "fit"> &
  MagicDiscoveryAfter;

/** The discovery [play] of a Magic Queue made; null for a first song, one played before or one not heard to the end. */
export const magicDiscovery = (
  { start, at, source, fit }: MagicPlay,
  isNew: boolean,
  { trackId, startedAt, endReason }: PlayEvent,
): MagicDiscovery | null =>
  at !== "first" && isNew && endReason === "completed"
    ? { trackId, startedAt, start, source, fit }
    : null;

/** [waiting] with [found] after them. */
export const withMagicDiscovery = (
  waiting: readonly MagicDiscovery[],
  found: MagicDiscovery,
): readonly MagicDiscovery[] => [...waiting, found].slice(-MAX_WAITING);

/** Whether [found]'s days are over at [now]. */
export const magicDiscoveryDue = ({ startedAt }: MagicDiscovery, now: number): boolean =>
  now >= startedAt + MAGIC_DISCOVERY_MS;

const isDiscovery = (value: unknown): value is MagicDiscovery => {
  if (typeof value !== "object" || value === null) return false;
  const { trackId, startedAt, start, source, fit } = value as Record<string, unknown>;
  return (
    typeof trackId === "string" &&
    typeof startedAt === "number" &&
    [...MAGIC_STARTS, "unknown"].some((known) => known === start) &&
    (source === "file" || source === "stream") &&
    GENRE_FITS.some((known) => known === fit)
  );
};

/** The discoveries kept as [stored] JSON; what doesn't read is left out. */
export const parseMagicDiscoveries = (stored: string | null): readonly MagicDiscovery[] => {
  if (stored === null) return [];
  try {
    const value: unknown = JSON.parse(stored);
    return Array.isArray(value) ? value.filter(isDiscovery) : [];
  } catch {
    return [];
  }
};

/**
 * Whether the listener chose to play a song from [context], rather than Wave: from any list, by
 * hand (no context), or as the song a queue was started from. A song's own queue is known by the
 * song's [trackIds]; what a Magic Queue was started from, its play's context can't tell
 * (`magicChosenPlay`).
 */
export const playedByChoice = (
  context: PlayContext | null,
  trackIds: ReadonlySet<string>,
): boolean => {
  if (context === null) return true;
  if (context.kind === SONG_PLAY_CONTEXT) return context.id !== null && trackIds.has(context.id);
  return !isMixContext(context.kind);
};

/** The seeds a continued queue takes from the listener's own list; a Discover mix gives a `list`. */
const OWN_LISTS: ReadonlySet<string> = new Set(["album", "artist", "playlist"]);

/**
 * Whether the listener chose the song [play] plays in [session]'s queue, by starting the queue
 * from that song: not one drawn from an album, a list or an artist. In a continued queue, it's
 * what was left of the album, artist or playlist they played, which goes on under the session.
 */
export const magicChosenPlay = (
  session: MagicSession,
  play: Pick<PlayEvent, "trackId" | "context">,
): boolean => {
  if (!playsIn(session, play)) return false;
  return session.continuation === true
    ? OWN_LISTS.has(session.seed.kind) &&
        session.used.includes(play.trackId) &&
        session.picks?.[play.trackId] === undefined
    : session.seed.kind === "track" && session.used[0] === play.trackId;
};

const AFTER = ["again", "favorite", "playlist", "download", "disliked"] as const;

/** The app log's line for [found], once its days are over. */
export const magicDiscoveryLine = (
  { start, source, fit }: MagicDiscovery,
  after: MagicDiscoveryAfter,
): string => {
  const came = AFTER.map((key) => `${key}=${after[key] ? "yes" : "no"}`).join(" ");
  // not UI text: the app log's line
  return `Magic Queue discovery: start=${start} source=${source} genre=${fit} ${came}`;
};

const LINE = new RegExp(
  `Magic Queue discovery: start=(${MAGIC_STARTS.join("|")}|unknown) source=(file|stream) genre=(${GENRE_FITS.join("|")}) ${AFTER.map((key) => `${key}=(yes|no)`).join(" ")}\\s*$`,
);

/** The discovery a log's [line] tells of (`magicDiscoveryLine`), or null for any other line. */
export const parseMagicDiscoveryLine = (line: string): MagicDiscoveryReport | null => {
  const match = LINE.exec(line);
  if (match === null) return null;
  const [, start, source, fit, again, favorite, playlist, download, disliked] = match;
  return {
    start: start as MagicDiscoveryReport["start"],
    source: source as MagicDiscoveryReport["source"],
    fit: fit as GenreFit,
    again: again === "yes",
    favorite: favorite === "yes",
    playlist: playlist === "yes",
    download: download === "yes",
    disliked: disliked === "yes",
  };
};

/** What came of some discoveries, each a share from 0 to 1, or null without one. */
export interface MagicDiscoveryRates {
  readonly discoveries: number;
  readonly again: number | null;
  /** Starred, put in a playlist or downloaded. */
  readonly kept: number | null;
  readonly disliked: number | null;
}

export const magicDiscoveryRates = (
  found: readonly MagicDiscoveryReport[],
): MagicDiscoveryRates => {
  const share = (counts: (one: MagicDiscoveryReport) => boolean): number | null =>
    found.length === 0 ? null : found.filter(counts).length / found.length;
  return {
    discoveries: found.length,
    again: share((one) => one.again),
    kept: share((one) => one.favorite || one.playlist || one.download),
    disliked: share((one) => one.disliked),
  };
};
