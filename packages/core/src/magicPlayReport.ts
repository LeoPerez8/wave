/**
 * What the app log says about a song a Magic Queue played (docs/spec.md, App
 * log, Magic Queue plays), and the early-skip and discovery rates read back
 * from it. The log is uploaded, so a line never names a song.
 */
import { loggedGenreKey } from "./genreMixes.ts";
import { GENRE_FITS, type GenreFit } from "./genreFit.ts";
import {
  BESIDE_TAGS,
  dominantFamily,
  MAGIC_QUEUE_CONTEXT,
  MAGIC_STARTS,
  magicPlaySignal,
  type BesideTag,
  type MagicPick,
  type MagicSession,
  type MagicStartedFrom,
} from "./magicQueue.ts";
import type { PlayEnd, PlayEvent } from "./playEvents.ts";
import type { QueueCommand, QueueState } from "./queue.ts";
import { recordedPlayContext } from "./recentlyPlayed.ts";
import { parseTrackId } from "./ytMusic.ts";

/** A play of a Magic Queue's song, as known when it starts. */
export interface MagicPlay extends Omit<MagicPick, "evidence"> {
  readonly decision?: NonNullable<MagicPick["evidence"]> & {
    readonly seed: string;
    readonly seedStyle: string;
    readonly target: number;
  };
  /** `unknown` for a session saved before starts were kept. */
  readonly start: MagicStartedFrom | "unknown";
  readonly source: "file" | "stream";
}

/** What the log says of a play beside its pick: read as the play starts and ends. */
export interface MagicPlayFacts {
  /** Its session's random tag (`magicPlayTags`). */
  readonly queue?: string;
  /** The song's first artist: their number in the session, and whether the listener had no counted play of theirs before; null when not known. */
  readonly artist?: { readonly number: number; readonly isNew: boolean } | null;
  /** The song was disliked by the time its play ended. */
  readonly disliked?: boolean;
}

/** How the log tells a session's plays from another's, kept on the phone: only the tag and numbers reach the log. */
export interface MagicPlayTags {
  readonly session: string;
  /** Drawn at random, so it says nothing of the session. */
  readonly queue: string;
  /** The first artists of the songs played, by key, in the order they came: the log numbers them. */
  readonly artists: readonly string[];
}

/** [session]'s tags: the [kept] ones while it's still their session, else new ones. */
export const magicPlayTags = (
  kept: MagicPlayTags | null,
  session: string,
  random: () => number,
): MagicPlayTags =>
  kept?.session === session
    ? kept
    : {
        session,
        queue: Math.floor(random() * 2 ** 32)
          .toString(16)
          .padStart(8, "0"),
        artists: [],
      };

/** The number of the artist [key] in [tags]' session, from 1, and the tags holding them. */
export const magicArtistNumber = (
  tags: MagicPlayTags,
  key: string,
): { readonly number: number; readonly tags: MagicPlayTags } => {
  const at = tags.artists.indexOf(key);
  return at >= 0
    ? { number: at + 1, tags }
    : { number: tags.artists.length + 1, tags: { ...tags, artists: [...tags.artists, key] } };
};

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
  /** Tells its session from the log's others. Lines from before #2904 have none, nor the fields below. */
  readonly queue?: string;
  /** Its first artist's number in the session. */
  readonly artist?: number;
  readonly newArtist?: boolean;
  readonly disliked?: boolean;
}

/** [session] opening on its picked song [trackId]: the app log calls it the first, not its batch's. */
export const magicOpenedBy = (session: MagicSession, trackId: string): MagicSession => ({
  ...session,
  picks: {
    ...session.picks,
    [trackId]: { fit: "unknown", ...session.picks?.[trackId], at: "first" },
  },
});

/** The tracks [command] makes [state]'s songs go on as: a file as its stream, a search as its find. */
const goesOnAs = (state: QueueState, command: QueueCommand): ReadonlyMap<string, string> => {
  switch (command.type) {
    case "filesStreamed":
      return command.becomes;
    case "streamPlaying":
      return new Map([[command.trackId, command.becomes]]);
    case "settled":
      return new Map(command.becomes === null ? [] : [[command.trackId, command.becomes]]);
    case "jumpTo": {
      const { key, becomes } = command;
      const trackId = state.entries.find((entry) => entry.key === key)?.trackId;
      return new Map(trackId === undefined || becomes === undefined ? [] : [[trackId, becomes]]);
    }
    default:
      return new Map();
  }
};

/**
 * [session] with its picks known by the tracks [command] makes them on [state] too, so they stay
 * its own; by the old ones still, as Undo can bring those back. The same one with none among them.
 */
export const magicPicksFollowing = (
  session: MagicSession,
  state: QueueState,
  command: QueueCommand,
): MagicSession => {
  const followed = [...goesOnAs(state, command)].flatMap(([trackId, becomes]) => {
    const pick = session.picks?.[trackId];
    return pick === undefined ? [] : [[becomes, pick] as const];
  });
  return followed.length === 0
    ? session
    : { ...session, picks: { ...session.picks, ...Object.fromEntries(followed) } };
};

/** Whether [play] plays from [session]'s queue, not from another or lined up by hand. */
export const playsIn = (session: MagicSession, play: Pick<PlayEvent, "context">): boolean => {
  const own = recordedPlayContext({ kind: MAGIC_QUEUE_CONTEXT, id: session.id }, session);
  return play.context !== null && play.context.kind === own?.kind && play.context.id === own.id;
};

/**
 * What [play] is to [session]: null unless it plays from its queue and the
 * session started with the song or picked it, so none for a song lined up by
 * hand or one of the queue a Continue Queue session goes on from.
 */
export const magicPlay = (
  session: MagicSession,
  play: Pick<PlayEvent, "trackId" | "context">,
): MagicPlay | null => {
  if (!playsIn(session, play)) return null;
  const pick =
    session.picks?.[play.trackId] ??
    (session.continuation !== true && session.used[0] === play.trackId
      ? ({ at: "first", fit: "unknown" } satisfies MagicPick)
      : null);
  return pick === null ? null : playOfPick(session, play.trackId, pick);
};

/** Use the leading seed family. Never copy free-form tags from a restored session. */
const decisionOf = (session: MagicSession, pick: MagicPick): Pick<MagicPlay, "decision"> => {
  if (!pick.evidence) return {};
  const { family, style, hint, radio, reserve } = pick.evidence;
  const seed = dominantFamily(new Map(Object.entries(session.seedProfile ?? {})));
  return {
    decision: {
      seed: loggedGenreKey(seed),
      seedStyle: loggedGenreKey(session.seedStyle),
      family: loggedGenreKey(family),
      style: loggedGenreKey(style),
      hint: loggedGenreKey(hint),
      target: Math.round(session.ytShare * 100),
      radio: Number.isSafeInteger(radio) && radio > 0 ? radio : 0,
      reserve: reserve === true,
      artistGenre: pick.evidence.artistGenre === true,
    },
  };
};

const playOfPick = (session: MagicSession, trackId: string, pick: MagicPick): MagicPlay => ({
  start: session.startedFrom ?? "unknown",
  at: pick.at,
  source: parseTrackId(trackId)?.kind === "yt" ? "stream" : "file",
  fit: pick.fit,
  ...decisionOf(session, pick),
  ...(pick.beside === undefined ? {} : { beside: pick.beside }),
});

/** The recommendation [trackId] of [session], played or not; null for a song it didn't pick. */
export const magicRecommendation = (session: MagicSession, trackId: string): MagicPlay | null => {
  const pick = session.picks?.[trackId];
  return pick === undefined || pick.at === "first" ? null : playOfPick(session, trackId, pick);
};

const endingOf = (end: PlayEnd): MagicPlayReport["ending"] => {
  const signal = magicPlaySignal(end);
  if (signal !== null) return signal === "skip" ? "early-skip" : "completed";
  const { endReason } = end.play;
  if (endReason !== "skipped") return endReason;
  return end.byNext ? "late-skip" : "left";
};

const placeText = (at: MagicPick["at"]): string => {
  if (typeof at === "string") return `place=${at}`;
  // not UI text: the app log's line
  return `batch=${at.batch} place=${at.place}`;
};

/** The app log's line for [play], which ended as [end] says. */
export const magicPlayLine = (
  { start, at, source, fit, beside, decision }: MagicPlay,
  isNew: boolean,
  end: PlayEnd,
  { queue, artist = null, disliked = false }: MagicPlayFacts = {},
): string => {
  const details = decision
    ? ` seed=${decision.seed} seedStyle=${decision.seedStyle} family=${decision.family} style=${decision.style} hint=${decision.hint} target=${decision.target} radio=${decision.radio} reserve=${decision.reserve ? "yes" : "no"} artistGenre=${decision.artistGenre ? "yes" : "no"}`
    : "";
  const seconds = Math.floor(end.play.listenedMs / 1000);
  const by =
    artist === null ? "" : ` artist=${artist.number} newartist=${artist.isNew ? "yes" : "no"}`;
  const genre = beside === undefined ? `genre=${fit}` : `genre=${fit} beside=${beside}`;
  // not UI text: the app log's line
  return `Magic Queue play: start=${start} ${placeText(at)} source=${source} new=${isNew ? "yes" : "no"} ${genre} end=${endingOf(end)} heard=${seconds}s${queue === undefined ? "" : ` queue=${queue}`}${by}${disliked ? " disliked=yes" : ""}${details}`;
};

const LINE = new RegExp(
  `Magic Queue play: start=(${MAGIC_STARTS.join("|")}|unknown) (?:place=(first|stand-in)|batch=(\\d+) place=(\\d+)) source=(file|stream) new=(yes|no) genre=(${GENRE_FITS.join("|")})(?: beside=(${BESIDE_TAGS.join("|")}))? end=(${ENDINGS.join("|")}) heard=(\\d+)s(?: queue=([0-9a-f]{8}))?(?: artist=(\\d+) newartist=(yes|no))?( disliked=yes)?(?: seed=(\\S+) seedStyle=(\\S+) family=(\\S+) style=(\\S+) hint=(\\S+) target=(\\d+) radio=(\\d+) reserve=(yes|no) artistGenre=(yes|no))?\\s*$`,
);

/** The play a log's [line] tells of (`magicPlayLine`), or null for any other line. */
export const parseMagicPlayLine = (line: string): MagicPlayReport | null => {
  const match = LINE.exec(line);
  if (match === null) return null;
  const [, start, only, batch, place, source, isNew, fit, beside, ending, seconds] = match;
  const [
    queue,
    artist,
    newArtist,
    disliked,
    seed,
    seedStyle,
    family,
    style,
    hint,
    target,
    radio,
    reserve,
    artistGenre,
  ] = match.slice(11);
  return {
    ...(seed === undefined
      ? {}
      : {
          decision: {
            seed,
            seedStyle: seedStyle!,
            family: family!,
            style: style!,
            hint: hint!,
            target: Number(target),
            radio: Number(radio),
            reserve: reserve === "yes",
            artistGenre: artistGenre === "yes",
          },
        }),
    start: start as MagicPlayReport["start"],
    at:
      only === undefined
        ? { batch: Number(batch), place: Number(place) }
        : (only as "first" | "stand-in"),
    source: source as MagicPlayReport["source"],
    isNew: isNew === "yes",
    fit: fit as GenreFit,
    ...(beside === undefined ? {} : { beside: beside as BesideTag }),
    ending: ending as MagicPlayReport["ending"],
    seconds: Number(seconds),
    ...(queue === undefined ? {} : { queue }),
    ...(artist === undefined ? {} : { artist: Number(artist), newArtist: newArtist === "yes" }),
    ...(disliked === undefined ? {} : { disliked: true }),
  };
};

/** How a recommendation left Up Next before it played: taken out, or disliked. */
export type MagicTurnedDown = "removed" | "disliked";

/** The app log's line for a recommendation turned down before it played. */
export const magicTurnedDownLine = (
  { start, at, source, fit }: MagicPlay,
  how: MagicTurnedDown,
): string => {
  // not UI text: the app log's line
  return `Magic Queue turned down: start=${start} ${placeText(at)} source=${source} genre=${fit} by=${how}`;
};

/** How the recommendation a log's [line] tells of was turned down, or null for any other line. */
export const parseMagicTurnedDownLine = (line: string): MagicTurnedDown | null =>
  (/Magic Queue turned down: .* by=(removed|disliked)\s*$/.exec(line)?.[1] as
    MagicTurnedDown | undefined) ?? null;

/** The rates of some plays, each a share from 0 to 1, or null without a play. */
export interface MagicPlayRates {
  readonly plays: number;
  /** Skipped with Next within `MAGIC_SKIP_MS`. */
  readonly earlySkip: number | null;
  /** New to the listener and heard to the end. */
  readonly discovery: number | null;
}

type NamedRates = MagicPlayRates & { readonly name: string };

/**
 * The songs Wave recommended (a batch's and the stand-ins), and apart from
 * them the first songs, which the listener usually picked.
 */
export interface MagicPlaySummary {
  /** Every recommendation: the Goal's two rates. */
  readonly total: MagicPlayRates;
  readonly byStart: readonly NamedRates[];
  /** Each place in a batch, and the Library stand-ins. */
  readonly byPlace: readonly NamedRates[];
  /** Of the songs a batch ranked: no ranking weighed a stand-in. */
  readonly byGenreFit: readonly NamedRates[];
  /** Of the same songs, those weighed by the precise genre beside their tag, and the others. */
  readonly byBesideTag: readonly NamedRates[];
  readonly firstByStart: readonly NamedRates[];
  readonly picks: MagicPickRates;
  readonly sessions: MagicSessionRates;
}

/** How the recommendations pleased, each a share from 0 to 1, or null without one to count. */
export interface MagicPickRates {
  /** Of all of them, heard to the end. */
  readonly heardOut: number | null;
  /** Of all of them, new to the listener. */
  readonly newSongs: number | null;
  /** Of the new ones, heard to the end: whether the queue takes its chances well. */
  readonly newHeardOut: number | null;
  /** Of those whose artist is known, by an artist new to the listener. */
  readonly newArtists: number | null;
  /** How many were disliked while they played. */
  readonly disliked: number;
}

/** How the sessions went, of the recommendations of each; lines without a session's tag count in none. */
export interface MagicSessionRates {
  readonly sessions: number;
  /** The median session's recommendations played and not skipped early. */
  readonly songs: number | null;
  /** The share of sessions with `MAGIC_SKIP_RUN` early skips in a row: the queue lost its way. */
  readonly skipRuns: number | null;
  /** The artists a session holds per 10 songs whose artist is known. */
  readonly artistsPer10: number | null;
}

/** This many early skips in a row say more than as many spread out. */
const MAGIC_SKIP_RUN = 3;

const shareOf = <T>(all: readonly T[], counts: (one: T) => boolean): number | null =>
  all.length === 0 ? null : all.filter(counts).length / all.length;

const pickRates = (plays: readonly MagicPlayReport[]): MagicPickRates => {
  const heardOut = (play: MagicPlayReport) => play.ending === "completed";
  return {
    heardOut: shareOf(plays, heardOut),
    newSongs: shareOf(plays, (play) => play.isNew),
    newHeardOut: shareOf(
      plays.filter((play) => play.isNew),
      heardOut,
    ),
    newArtists: shareOf(
      plays.filter((play) => play.newArtist !== undefined),
      (play) => play.newArtist === true,
    ),
    disliked: plays.filter((play) => play.disliked === true).length,
  };
};

const hasSkipRun = (plays: readonly MagicPlayReport[]): boolean => {
  let run = 0;
  return plays.some((play) => {
    run = play.ending === "early-skip" ? run + 1 : 0;
    return run >= MAGIC_SKIP_RUN;
  });
};

const median = (values: readonly number[]): number | null => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  if (sorted.length === 0) return null;
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

const sessionRates = (plays: readonly MagicPlayReport[]): MagicSessionRates => {
  const byQueue = new Map<string, MagicPlayReport[]>();
  for (const play of plays) {
    if (play.queue === undefined) continue;
    const own = byQueue.get(play.queue);
    if (own === undefined) byQueue.set(play.queue, [play]);
    else own.push(play);
  }
  const sessions = [...byQueue.values()];
  let known = 0;
  let artists = 0;
  for (const own of sessions) {
    const named = own.flatMap(({ artist }) => (artist === undefined ? [] : [artist]));
    known += named.length;
    artists += new Set(named).size;
  }
  return {
    sessions: sessions.length,
    songs: median(sessions.map((own) => own.filter((play) => play.ending !== "early-skip").length)),
    skipRuns: shareOf(sessions, hasSkipRun),
    artistsPer10: known === 0 ? null : (artists / known) * 10,
  };
};

const ratesOf = (plays: readonly MagicPlayReport[]): MagicPlayRates => ({
  plays: plays.length,
  earlySkip: shareOf(plays, (play) => play.ending === "early-skip"),
  discovery: shareOf(plays, (play) => play.isNew && play.ending === "completed"),
});

/** The rates of those of [plays] that [belongs] says, as [name]; none without a play. */
const group = (
  plays: readonly MagicPlayReport[],
  name: string,
  belongs: (play: MagicPlayReport) => boolean,
): NamedRates[] => {
  const own = plays.filter(belongs);
  return own.length === 0 ? [] : [{ name, ...ratesOf(own) }];
};

const ratesByStart = (plays: readonly MagicPlayReport[]): NamedRates[] =>
  [...MAGIC_STARTS, "unknown"].flatMap((start) =>
    group(plays, start, (play) => play.start === start),
  );

/**
 * The rates of [plays]' recommendations in total and by start, place and
 * genre fit, and of the first songs by start; a group without plays is left out.
 */
export const magicPlaySummary = (plays: readonly MagicPlayReport[]): MagicPlaySummary => {
  const recommended = plays.filter((play) => play.at !== "first");
  const placeOf = ({ at }: MagicPlayReport): number | null =>
    typeof at === "string" ? null : at.place;
  const lastPlace = plays.reduce((last, play) => Math.max(last, placeOf(play) ?? 0), 0);
  return {
    total: ratesOf(recommended),
    byStart: ratesByStart(recommended),
    byPlace: [
      ...Array.from({ length: lastPlace }, (_, index) => index + 1).flatMap((place) =>
        group(recommended, `place ${place}`, (play) => placeOf(play) === place),
      ),
      ...group(recommended, "stand-in", (play) => play.at === "stand-in"),
    ],
    byGenreFit: GENRE_FITS.flatMap((fit) =>
      group(recommended, fit, (play) => placeOf(play) !== null && play.fit === fit),
    ),
    byBesideTag: [...BESIDE_TAGS, "none"].flatMap((name) =>
      group(
        recommended,
        name,
        (play) => placeOf(play) !== null && (play.beside ?? "none") === name,
      ),
    ),
    firstByStart: ratesByStart(plays.filter((play) => play.at === "first")),
    picks: pickRates(recommended),
    sessions: sessionRates(recommended),
  };
};
