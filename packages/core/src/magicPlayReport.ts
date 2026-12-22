/**
 * What the app log says about a song a Magic Queue played (docs/spec.md, App
 * log, Magic Queue plays), and the early-skip and discovery rates read back
 * from it. The log is uploaded, so a line never names a song.
 */
import { GENRE_FITS, type GenreFit } from "./genreFit.ts";
import {
  MAGIC_QUEUE_CONTEXT,
  MAGIC_STARTS,
  magicPlaySignal,
  type MagicPick,
  type MagicSession,
  type MagicStartedFrom,
} from "./magicQueue.ts";
import type { PlayEnd, PlayEvent } from "./playEvents.ts";
import { recordedPlayContext } from "./recentlyPlayed.ts";
import { parseTrackId } from "./ytMusic.ts";

/** A play of a Magic Queue's song, as known when it starts. */
export interface MagicPlay extends MagicPick {
  /** `unknown` for a session saved before starts were kept. */
  readonly start: MagicStartedFrom | "unknown";
  readonly source: "file" | "stream";
}

/**
 * How a play ended. `early-skip` and `completed` are `magicPlaySignal`'s skip
 * and song played through; `late-skip` is Next after that, and `left` moving
 * on another way (Previous, another entry, a new queue).
 */
const ENDINGS = ["completed", "early-skip", "late-skip", "left", "stopped", "interrupted"] as const;

/** A line of the log, read back. */
export interface MagicPlayReport extends MagicPlay {
  /** The listener had no counted play of the song before this one. */
  readonly isNew: boolean;
  readonly ending: (typeof ENDINGS)[number];
  readonly seconds: number;
}

/**
 * What [play] is to [session]: null unless it plays from its queue and the
 * session started with the song or picked it, so none for a song lined up by
 * hand or one of the queue a Continue Queue session goes on from.
 */
export const magicPlay = (
  session: MagicSession,
  play: Pick<PlayEvent, "trackId" | "context">,
): MagicPlay | null => {
  const own = recordedPlayContext({ kind: MAGIC_QUEUE_CONTEXT, id: session.id }, session);
  if (play.context === null || play.context.kind !== own?.kind || play.context.id !== own.id)
    return null;
  const pick =
    session.picks?.[play.trackId] ??
    (session.continuation !== true && session.used[0] === play.trackId
      ? ({ at: "first", fit: "unknown" } satisfies MagicPick)
      : null);
  if (pick === null) return null;
  return {
    start: session.startedFrom ?? "unknown",
    at: pick.at,
    source: parseTrackId(play.trackId)?.kind === "yt" ? "stream" : "file",
    fit: pick.fit,
  };
};

const endingOf = (end: PlayEnd): MagicPlayReport["ending"] => {
  const signal = magicPlaySignal(end);
  if (signal !== null) return signal === "skip" ? "early-skip" : "completed";
  const { endReason } = end.play;
  if (endReason !== "skipped") return endReason;
  return end.byNext ? "late-skip" : "left";
};

/** The app log's line for [play], which ended as [end] says. */
export const magicPlayLine = (
  { start, at, source, fit }: MagicPlay,
  isNew: boolean,
  end: PlayEnd,
): string => {
  const place = typeof at === "string" ? `place=${at}` : `batch=${at.batch} place=${at.place}`;
  const seconds = Math.floor(end.play.listenedMs / 1000);
  // not UI text: the app log's line
  return `Magic Queue play: start=${start} ${place} source=${source} new=${isNew ? "yes" : "no"} genre=${fit} end=${endingOf(end)} heard=${seconds}s`;
};

const LINE = new RegExp(
  `Magic Queue play: start=(${MAGIC_STARTS.join("|")}|unknown) (?:place=(first|stand-in)|batch=(\\d+) place=(\\d+)) source=(file|stream) new=(yes|no) genre=(${GENRE_FITS.join("|")}) end=(${ENDINGS.join("|")}) heard=(\\d+)s\\s*$`,
);

/** The play a log's [line] tells of (`magicPlayLine`), or null for any other line. */
export const parseMagicPlayLine = (line: string): MagicPlayReport | null => {
  const match = LINE.exec(line);
  if (match === null) return null;
  const [, start, only, batch, place, source, isNew, fit, ending, seconds] = match;
  return {
    start: start as MagicPlayReport["start"],
    at:
      only === undefined
        ? { batch: Number(batch), place: Number(place) }
        : (only as "first" | "stand-in"),
    source: source as MagicPlayReport["source"],
    isNew: isNew === "yes",
    fit: fit as GenreFit,
    ending: ending as MagicPlayReport["ending"],
    seconds: Number(seconds),
  };
};

/** The rates of some plays, each a share from 0 to 1, or null without a play. */
export interface MagicPlayRates {
  readonly plays: number;
  /** Skipped with Next within `MAGIC_SKIP_MS`. */
  readonly earlySkip: number | null;
  /** New to the listener and heard to the end. */
  readonly discovery: number | null;
}

export interface MagicPlaySummary {
  readonly total: MagicPlayRates;
  readonly byStart: readonly (MagicPlayRates & { readonly name: string })[];
  /** The first song, each place in a batch, and the Library stand-ins. */
  readonly byPlace: readonly (MagicPlayRates & { readonly name: string })[];
  /** Of the songs a batch ranked: no ranking weighed the first song or a stand-in. */
  readonly byGenreFit: readonly (MagicPlayRates & { readonly name: string })[];
}

const ratesOf = (plays: readonly MagicPlayReport[]): MagicPlayRates => {
  const share = (counts: (play: MagicPlayReport) => boolean): number | null =>
    plays.length === 0 ? null : plays.filter(counts).length / plays.length;
  return {
    plays: plays.length,
    earlySkip: share((play) => play.ending === "early-skip"),
    discovery: share((play) => play.isNew && play.ending === "completed"),
  };
};

/** The rates of [plays] in total and by start, place and genre fit; a group without plays is left out. */
export const magicPlaySummary = (plays: readonly MagicPlayReport[]): MagicPlaySummary => {
  const group = (name: string, belongs: (play: MagicPlayReport) => boolean) => {
    const own = plays.filter(belongs);
    return own.length === 0 ? [] : [{ name, ...ratesOf(own) }];
  };
  const placeOf = ({ at }: MagicPlayReport): number | null =>
    typeof at === "string" ? null : at.place;
  const lastPlace = plays.reduce((last, play) => Math.max(last, placeOf(play) ?? 0), 0);
  return {
    total: ratesOf(plays),
    byStart: [...MAGIC_STARTS, "unknown"].flatMap((start) =>
      group(start, (play) => play.start === start),
    ),
    byPlace: [
      ...group("first song", (play) => play.at === "first"),
      ...Array.from({ length: lastPlace }, (_, index) => index + 1).flatMap((place) =>
        group(`place ${place}`, (play) => placeOf(play) === place),
      ),
      ...group("stand-in", (play) => play.at === "stand-in"),
    ],
    byGenreFit: GENRE_FITS.flatMap((fit) =>
      group(fit, (play) => placeOf(play) !== null && play.fit === fit),
    ),
  };
};
