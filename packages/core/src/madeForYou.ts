/**
 * Made for you (phase 1 of smart playlists, spec #2420): fixed playlists Wave
 * builds on the phone from the Library and the owner's listening. Nothing is
 * created, edited or deleted: each one exists while it has songs, shows on
 * Home's Made for you section and plays from its page.
 *
 * Everything here is pure: the app reads the inputs and draws the result.
 * Each playlist is a rule over [MadeForYouInputs]; a later one adds its id,
 * its inputs and its rule, and takes its place in Home's order:
 * Throwbacks' steps, New releases for you, Global top, Forgotten favorites,
 * Just arrived, Never played.
 */

import { compareNames } from "./compareNames.ts";
import type { Catalogue } from "./catalogueEn.ts";
import type { FollowRelease, ReleaseSong, ReleaseType } from "./followedArtists.ts";
import { formatDateParts } from "./formatting.ts";
import { inYourOrbitWindow } from "./inYourOrbit.ts";
import { byAdded, dailyDrawScore, localDayStart, monthsBefore } from "./madeForYouDays.ts";
import type { AppLanguage } from "./localisation.ts";
import type { QueueContext } from "./queue.ts";
import { withoutTakenOut, type MadeForYouTakenOut } from "./smartTakenOut.ts";
import {
  isSmartRulesId,
  ownSmartRules,
  smartRulesDescription,
  smartRulesEmpty,
  smartRulesPick,
  SMART_RULES_IDS,
  type SmartRulesId,
  type SmartSong,
  type StoredSmartRules,
} from "./smartRules.ts";
import { rankEntityPlays, type EntityPlayTotals, type StatsWindow } from "./stats.ts";
import { isFiniteNumber, isRecord, readStoredRecord } from "./storedJson.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";
import { GLOBAL_TOP_PLACES } from "./ytGlobalChart.ts";
import { recordingMatchTitle } from "./ytMusic.ts";

/**
 * A playlist of Made for you, by its fixed id. The ids are what a choice to
 * show one in Playlists will keep, so they never change.
 */
export type MadeForYouId =
  | ThrowbackId
  | "releases-for-you"
  | "global-top"
  | "forgotten-favorites"
  | "just-arrived"
  | "never-played";

/**
 * A Throwbacks step's id: `throwback-1m`, `throwback-3m`, `throwback-6m`,
 * `throwback-1y`, `throwback-2y`…
 */
export type ThrowbackId = `throwback-${number}${"m" | "y"}`;

/** A playlist of Made for you that isn't a Throwbacks step: one of a fixed few. */
type FixedId = Exclude<MadeForYouId, ThrowbackId>;

/** The playlists after Throwbacks' steps, in Home's order. */
const MADE_FOR_YOU_IDS: readonly FixedId[] = [
  "releases-for-you",
  "global-top",
  "forgotten-favorites",
  "just-arrived",
  "never-played",
];

const isFixedId = (id: string): id is FixedId =>
  (MADE_FOR_YOU_IDS as readonly string[]).includes(id);

/** Whether [id] names a playlist of Made for you (a page opened by a link, say). */
export const isMadeForYouId = (id: string): id is MadeForYouId =>
  isFixedId(id) || throwbackStepOf(id) !== null;

/**
 * The play context kind of a smart playlist; its id is the playlist's. Its
 * plays count like any other, and for none of the owner's playlists (From
 * your library).
 */
export const SMART_PLAY_CONTEXT = "smart";

/** The context a play from the smart playlist [id] records. */
export const smartPlayContext = (id: MadeForYouId): QueueContext => ({
  kind: SMART_PLAY_CONTEXT,
  id,
});

/** A Library song as the rules read it: its id and when it entered the Library. */
export interface MadeForYouSong {
  readonly id: number;
  readonly addedAt: number;
}

/**
 * A Library song's listening, as Forgotten favorites and Never played read it:
 * one light row per Library song (no title, no cover), from which they pick
 * the few whose full rows the app then reads (`madeForYouSongsToRead`).
 * Counted plays are Stats': imported ones, other phones' and the song's
 * streams count.
 */
export interface MadeForYouListening extends MadeForYouSong {
  /**
   * What makes it the same song on another phone (Core's `recordingKey`):
   * Never played's daily draw scores it, so phones with the same Library pick
   * the same songs. Null until the Library is keyed; the id stands in.
   */
  readonly recordingKey: string | null;
  /** When its latest counted play started; null when it has none. */
  readonly lastCountedAt: number | null;
  /**
   * Whether it has a counted play that started before today's local midnight
   * (`madeForYouToday`): a song first played today stays in Never played
   * until tomorrow.
   */
  readonly countedBeforeToday: boolean;
  /** When it became a favorite; null when it isn't one. */
  readonly starredAt: number | null;
}

/** A Library song, or (for the playlists that stream) a YouTube Music song the Library lacks. */
export type MadeForYouTrack<S, Y> =
  | { readonly source: "library"; readonly track: S }
  | { readonly source: "stream"; readonly song: Y };

/**
 * A counted play inside one of Throwbacks' weeks (`throwbackWindows`), as
 * Stats counts it: of a Library song (its file plays it), or of a song the
 * Library lacks, streamed ([stream]: the YT Music song it last streamed as).
 * [imported]: BlackPlayer's import brought it (its date an estimate); else
 * Wave recorded it.
 */
export type ThrowbackPlay<Y = YtAlbumSong> = (MadeForYouSong | { readonly stream: Y }) & {
  readonly at: number;
  readonly imported: boolean;
};

/** What Throwbacks reads: the counted plays of its weeks, and the oldest counted play. */
export interface MadeForYouThrowbacks<Y = YtAlbumSong> {
  /** When the oldest counted play started; null with none, and then no step runs. */
  readonly oldestPlayAt: number | null;
  /**
   * The counted plays inside the weeks of `throwbackWindows(now,
   * oldestPlayAt)`. Plays outside them may be among them: the rule leaves them
   * out.
   */
  readonly plays: readonly ThrowbackPlay<Y>[];
}

/** A song YouTube Music lists (Global top's chart): its video is what the rules know it by. */
export interface MadeForYouStream {
  readonly videoId: string;
}

/** One row of the kept chart: its place (1 is the top) and its song. */
export interface MadeForYouChartEntry<Y> {
  readonly position: number;
  readonly song: Y;
}

/**
 * The Library songs the chart's videos already are, by the chart's video id:
 * the song downloaded from that video ([byVideo]), else a Library song with a
 * file that is the same recording ([byRecording]).
 */
export interface MadeForYouChartCopies<S> {
  readonly byVideo: ReadonlyMap<string, S>;
  readonly byRecording: ReadonlyMap<string, S>;
}

/** A song of a release, with the title that tells it from the release's others. */
export interface MadeForYouReleaseSong<T> {
  readonly title: string;
  readonly song: T;
}

/**
 * A release of an artist New releases for you looks at, as the release lookup
 * (`@wave/client`'s `artistReleasesLookup`) kept it: its songs in album order,
 * the Library album's when the Library has it, YT Music's album's when it was
 * matched there.
 */
export interface MadeForYouRelease<S, Y> {
  readonly key: string;
  /** Its artist's follow key: a song is the same song on two releases of one artist. */
  readonly artistKey: string;
  readonly type: ReleaseType;
  /** Its release day as Deezer gives it, `2026-12-12`; any other shape is left out. */
  readonly releaseDate: string;
  /** The Library album's songs, in album order; null when the Library lacks it. */
  readonly library: readonly MadeForYouReleaseSong<S>[] | null;
  /** YT Music's album's songs, in album order; null when not found there. */
  readonly ytMusic: readonly MadeForYouReleaseSong<Y>[] | null;
}

/** What the last release lookup kept for New releases for you. */
export interface MadeForYouReleases<S, Y> {
  readonly releases: readonly MadeForYouRelease<S, Y>[];
  /** The keys of the releases hidden in the follow feed: they stay out here too. */
  readonly hidden: readonly string[];
}

/** What the rules read: the app gathers them in one pass. */
export interface MadeForYouInputs<S extends MadeForYouSong, Y = never> {
  readonly now: number;
  /**
   * The Library songs added from `justArrivedFrom(now)` on. Older songs may be
   * among them: the rule leaves them out.
   */
  readonly arrived: readonly S[];
  /**
   * The Library songs' listening. The read may leave out songs neither rule
   * can pick at [now] (played before today and no forgotten favorite: last
   * activity from `forgottenFavoritesBefore(now)` on); the rules decide.
   */
  readonly listening: readonly MadeForYouListening[];
  /**
   * The full rows of the songs `madeForYouSongsToRead` names, by id. A picked
   * song whose row isn't here yet (its read on its way) is left out.
   */
  readonly rows: ReadonlyMap<number, S>;
  /** Whether the owner dislikes [song]: a disliked song is in none of them. */
  readonly disliked: (song: MadeForYouSong) => boolean;
  /** Throwbacks' plays; none read, no step. */
  readonly throwbacks?: MadeForYouThrowbacks<Y> | undefined;
  /**
   * The ids shown in Playlists (`settings.smartPlaylistsShown`): a Throwbacks
   * step shown there stays below 5 songs, empty too.
   */
  readonly shown?: readonly string[] | undefined;
  /** Whether the owner dislikes the YT Music song [song]. */
  readonly dislikedStream: (song: Y) => boolean;
  /** YouTube Music's switch: off, nothing streams, so a release the Library lacks is left out. */
  readonly ytMusic: boolean;
  /** New releases for you's releases; null before the release lookup first answered. */
  readonly releases: MadeForYouReleases<S, Y> | null;
  /**
   * Global top's kept global chart, its top 50 places in chart order, each
   * with the place the chart gave it; null before the first read answered.
   */
  readonly chart: readonly MadeForYouChartEntry<Y>[] | null;
  readonly chartCopies: MadeForYouChartCopies<S>;
  /**
   * The songs taken out of Forgotten favorites, Just arrived and Never played
   * (`smartTakenOut.ts`): each never enters that playlist, and with a limit the
   * next song takes its place. None by default.
   */
  readonly takenOut?: MadeForYouTakenOut | undefined;
  /**
   * The owner's rules for Forgotten favorites, Just arrived and Never played
   * (`parseSmartRules`), by id: one with none, or with its original rules,
   * follows its original rules on the reads above.
   */
  readonly smartRules?: Partial<Record<SmartRulesId, StoredSmartRules | null>> | undefined;
  /**
   * Every Library song's light row (missing ones too), which a playlist with
   * the owner's rules picks from; its picks' full rows are in [rows]. Read
   * only while one has them; undefined before (such a playlist is "loading").
   */
  readonly smartSongs?: readonly SmartSong[] | undefined;
}

/** New releases for you: the release a song belongs to; each release's first song carries its line. */
export interface MadeForYouReleaseMark {
  readonly key: string;
  readonly type: ReleaseType;
  /** Its release day's local midnight. */
  readonly releasedAt: number;
  readonly first: boolean;
}

/** One song of a playlist, with what its row shows besides the song. */
export type MadeForYouEntry<S, Y> = MadeForYouTrack<S, Y> & {
  readonly release?: MadeForYouReleaseMark;
  /** A Throwbacks step's counted plays of it that week ("9×"). */
  readonly plays?: number;
  /** Global top: its place on the chart. */
  readonly position?: number;
  /**
   * Forgotten favorites, Just arrived and Never played: the Library song's recording key, which
   * takes it out of the playlist (`takeOutKeyOf`); absent while it has none.
   */
  readonly recordingKey?: string;
};

/** A playlist as the rules leave it: its songs in its order. */
export interface MadeForYouPlaylist<S, Y = never> {
  readonly id: MadeForYouId;
  /** "loading": one that reads the network, before its first answer (no songs then). */
  readonly status: "ready" | "loading";
  readonly songs: readonly MadeForYouEntry<S, Y>[];
  /**
   * The owner's rules it was worked out by (Forgotten favorites, Just arrived
   * or Never played's, `smartRules.ts`); absent while it follows Wave's own.
   */
  readonly rules?: StoredSmartRules;
}

const ARRIVED_DAYS = 30;
const RELEASE_DAYS = 30;
const DAY = 86_400_000;
const FORGOTTEN_MONTHS = 6;
/** How many songs New releases for you, Forgotten favorites and Never played hold at most. */
const LIST_LIMIT = 50;

const library = <S, Y>(track: S): MadeForYouTrack<S, Y> => ({ source: "library", track });

/**
 * Where Just arrived starts at [now]: local midnight of today minus 30
 * calendar days, so the list moves on at midnight, daylight saving or not.
 */
export const justArrivedFrom = (now: number): number => localDayStart(now, ARRIVED_DAYS);

/** Local midnight of [now]'s day: the day Never played's pick and seed belong to. */
export const madeForYouToday = (now: number): number => localDayStart(now);

/**
 * Where Forgotten favorites' activity must end at [now]: local midnight after
 * the day 6 calendar months before today (a day that month lacks becomes its
 * last day: 31 Aug gives 28 Feb), so a song last played or starred that day or
 * earlier is forgotten, and the list moves on at midnight.
 */
export const forgottenFavoritesBefore = (now: number): number => {
  const { year, month, day } = monthsBefore(now, FORGOTTEN_MONTHS);
  return new Date(year, month, day + 1).getTime();
};

/** What Forgotten favorites and Never played read: the light rows, the dislikes, the songs taken out. */
type ListeningInputs = Pick<MadeForYouInputs<MadeForYouSong>, "now" | "listening" | "disliked"> &
  Partial<Pick<MadeForYouInputs<MadeForYouSong>, "takenOut">>;

/** The light rows the playlist [id] picks from: the songs taken out of it left out. */
const listeningOf = (id: MadeForYouId, inputs: ListeningInputs): readonly MadeForYouListening[] =>
  withoutTakenOut(id, inputs.listening, inputs.takenOut, (song) => song.recordingKey);

/** A song's last activity, for Forgotten favorites: its latest counted play, else its star. */
const lastActivity = (song: MadeForYouListening): number | null =>
  song.lastCountedAt ?? song.starredAt;

/**
 * Forgotten favorites: the favorites whose last activity was 6 calendar
 * months ago or more (yesterday's never-played favorite isn't forgotten),
 * oldest activity first, up to 50.
 */
const forgottenPick = (inputs: ListeningInputs): MadeForYouListening[] => {
  const before = forgottenFavoritesBefore(inputs.now);
  return listeningOf("forgotten-favorites", inputs)
    .flatMap((song) => {
      const last = lastActivity(song);
      return song.starredAt === null || last === null || last >= before || inputs.disliked(song)
        ? []
        : [{ song, last }];
    })
    .sort((a, b) => a.last - b.last || byAdded(a.song, b.song))
    .slice(0, LIST_LIMIT)
    .map(({ song }) => song);
};

/** A Throwbacks step: that many months or years before today. */
export interface ThrowbackStep {
  readonly unit: "month" | "year";
  readonly count: number;
}

/** The month steps, before the years 1, 2, 3… */
const THROWBACK_MONTHS: readonly number[] = [1, 3, 6];
/** How many songs a Throwbacks step holds at most. */
const THROWBACK_LIMIT = 25;
/** How many distinct songs a step's week needs for the step to exist (and have a Home card). */
export const THROWBACK_MINIMUM = 5;

/** [step]'s id ("throwback-1y"). */
// not UI text: a Made for you playlist id, kept in settings and routes
export const throwbackId = (step: ThrowbackStep): ThrowbackId =>
  `throwback-${step.count}${step.unit === "month" ? "m" : "y"}`;

/** The step a Throwbacks id names; null for any other text, or a step that isn't one. */
export const throwbackStepOf = (id: string): ThrowbackStep | null => {
  const match = /^throwback-([1-9]\d{0,2})([my])$/.exec(id);
  if (match === null) return null;
  const count = Number(match[1]);
  if (match[2] === "y") return { unit: "year", count };
  return THROWBACK_MONTHS.includes(count) ? { unit: "month", count } : null;
};

/** The step of a Throwbacks id this Wave knows (`isMadeForYouId`). */
const stepOf = (id: ThrowbackId): ThrowbackStep => ({
  unit: id.endsWith("y") ? "year" : "month",
  count: Number(id.slice("throwback-".length, -1)),
});

/**
 * A Throwbacks step's week: from local midnight 3 days before its centre
 * (today minus the step) to local midnight 4 days after, exclusive.
 */
export interface ThrowbackWindow {
  readonly id: ThrowbackId;
  readonly step: ThrowbackStep;
  readonly start: number;
  readonly end: number;
}

/**
 * [step]'s week at [now]: 7 local calendar days centred on today minus the
 * step, a day the target month lacks becoming its last (31 Mar − 1 month =
 * 28/29 Feb; 29 Feb − 1 year = 28 Feb), midnight to midnight, daylight saving
 * or not. It moves a day at local midnight.
 */
export const throwbackWindow = (now: number, step: ThrowbackStep): ThrowbackWindow => {
  const { year, month, day } = monthsBefore(
    now,
    step.unit === "month" ? step.count : step.count * 12,
  );
  return {
    id: throwbackId(step),
    step,
    start: new Date(year, month, day - 3).getTime(),
    end: new Date(year, month, day + 4).getTime(),
  };
};

/**
 * Throwbacks' weeks at [now], the most recent first: 1, 3 and 6 months, then
 * 1, 2, 3… years, while the week ends after the oldest counted play
 * ([oldestPlayAt]; null, none). The app reads only the plays inside them.
 */
export const throwbackWindows = (now: number, oldestPlayAt: number | null): ThrowbackWindow[] => {
  const windows: ThrowbackWindow[] = [];
  if (oldestPlayAt === null) return windows;
  for (const count of THROWBACK_MONTHS) {
    const window = throwbackWindow(now, { unit: "month", count });
    if (window.end <= oldestPlayAt) return windows;
    windows.push(window);
  }
  for (let count = 1; ; count++) {
    const window = throwbackWindow(now, { unit: "year", count });
    if (window.end <= oldestPlayAt) return windows;
    windows.push(window);
  }
};

/** One song of a step's week: a Library song or a streamed one, with its plays that week. */
interface ThrowbackPick<Y> {
  readonly track: MadeForYouTrack<MadeForYouSong, Y>;
  readonly plays: number;
  readonly latest: number;
}

/** A step's songs' tie-break after their plays: newest added, then the id; a streamed song after the Library's, by its video. */
const throwbackTie = <Y extends MadeForYouStream>(
  a: MadeForYouTrack<MadeForYouSong, Y>,
  b: MadeForYouTrack<MadeForYouSong, Y>,
): number => {
  if (a.source === "library") return b.source === "library" ? byAdded(a.track, b.track) : -1;
  if (b.source === "library") return 1;
  return a.song.videoId < b.song.videoId ? -1 : a.song.videoId > b.song.videoId ? 1 : 0;
};

/**
 * What Throwbacks' steps read. A streamed song's dislike and YouTube Music's
 * switch may be unknown (Home works out which rows to read before them): a
 * streamed song then counts, so the steps read can only be more.
 */
type ThrowbackInputs<Y> = Pick<
  MadeForYouInputs<MadeForYouSong, Y>,
  "now" | "disliked" | "throwbacks" | "shown"
> &
  Partial<Pick<MadeForYouInputs<MadeForYouSong, Y>, "dislikedStream" | "ytMusic">>;

/**
 * Each Throwbacks step that exists at [inputs.now], the most recent first,
 * with every song of its week ranked: a step exists while its week holds 5
 * distinct songs or more (disliked ones out), or while it is shown in
 * Playlists. Its songs are the first 25. Counted plays are Stats': a Library
 * song's and a streamed one's (out while YouTube Music is off: nothing
 * streams). Month steps count only plays Wave recorded; year steps
 * BlackPlayer's imported plays too. Order: plays that week, most first, then
 * the latest play that week, then newest added and the id.
 */
const throwbackSteps = <Y extends MadeForYouStream>(
  inputs: ThrowbackInputs<Y>,
): { readonly window: ThrowbackWindow; readonly ranked: readonly ThrowbackPick<Y>[] }[] => {
  if (inputs.throwbacks === undefined) return [];
  const { oldestPlayAt, plays } = inputs.throwbacks;
  const shown = inputs.shown ?? [];
  return throwbackWindows(inputs.now, oldestPlayAt).flatMap((window) => {
    const tally = new Map<string, ThrowbackPick<Y>>();
    for (const play of plays) {
      if (play.at < window.start || play.at >= window.end) continue;
      // BlackPlayer's dates are estimates: close enough for a year, not for a month.
      if (play.imported && window.step.unit === "month") continue;
      const track: MadeForYouTrack<MadeForYouSong, Y> =
        "stream" in play
          ? { source: "stream", song: play.stream }
          : { source: "library", track: play };
      const key = entryKey(track);
      const seen = tally.get(key);
      tally.set(
        key,
        seen === undefined
          ? { track, plays: 1, latest: play.at }
          : { ...seen, plays: seen.plays + 1, latest: Math.max(seen.latest, play.at) },
      );
    }
    const ranked = [...tally.values()]
      .filter(({ track }) =>
        track.source === "library"
          ? !inputs.disliked(track.track)
          : inputs.ytMusic !== false && inputs.dislikedStream?.(track.song) !== true,
      )
      .sort((a, b) => b.plays - a.plays || b.latest - a.latest || throwbackTie(a.track, b.track));
    return ranked.length >= THROWBACK_MINIMUM || shown.includes(window.id)
      ? [{ window, ranked }]
      : [];
  });
};

/**
 * Never played: songs with no counted play before today (one first played
 * today stays until tomorrow). Each day's pick scores every candidate
 * `hash(seed + recording key)`, the seed being the local day, and keeps the
 * 50 lowest in that order: the same all day, the same on two phones with the
 * same Library, and a song added mid-day swaps at most one.
 */
const neverPlayedPick = (inputs: ListeningInputs): MadeForYouListening[] => {
  const today = madeForYouToday(inputs.now);
  return listeningOf("never-played", inputs)
    .filter(
      (song) =>
        (song.lastCountedAt === null ||
          (song.lastCountedAt >= today && !song.countedBeforeToday)) &&
        !inputs.disliked(song),
    )
    .map((song) => ({ song, score: dailyDrawScore(inputs.now, song) }))
    .sort((a, b) => a.score - b.score || byAdded(a.song, b.song))
    .slice(0, LIST_LIMIT)
    .map(({ song }) => song);
};

/**
 * The Library songs whose full rows Forgotten favorites, Never played and
 * Throwbacks need at [inputs.now], by id: up to 100 for the first two (by
 * the owner's rules when they have some, phase 1's picks then left out), and
 * each Throwbacks step's first 25 Library songs (its streamed songs need no
 * row, and may leave once their dislikes are known): bounded by the steps,
 * whatever the Library's size.
 */
export const madeForYouSongsToRead = <Y extends MadeForYouStream = never>(
  inputs: ListeningInputs &
    ThrowbackInputs<Y> &
    Pick<MadeForYouInputs<MadeForYouSong, Y>, "smartRules" | "smartSongs">,
): number[] => [
  ...new Set([
    ...throwbackSteps(inputs).flatMap((step) =>
      step.ranked
        .flatMap(({ track }) => (track.source === "library" ? [track.track.id] : []))
        .slice(0, THROWBACK_LIMIT),
    ),
    // A playlist that follows the owner's rules reads nothing of phase 1's for itself.
    ...[
      ...(ownedRules(inputs, "forgotten-favorites") === null ? forgottenPick(inputs) : []),
      ...(ownedRules(inputs, "never-played") === null ? neverPlayedPick(inputs) : []),
      ...SMART_RULES_IDS.flatMap((id) => ownedPick(inputs, id) ?? []),
    ].map((song) => song.id),
  ]),
];

/**
 * Whether Made for you needs the light listening read (`MadeForYouListening`): only while
 * Forgotten favorites or Never played follows Wave's own rules, which pick from it.
 */
export const madeForYouReadsListening = (
  smartRules: MadeForYouInputs<MadeForYouSong>["smartRules"],
): boolean =>
  ownedRules({ smartRules }, "forgotten-favorites") === null ||
  ownedRules({ smartRules }, "never-played") === null;

/** The owner's rules [id] follows; null while its original rules run. */
const ownedRules = (
  inputs: Pick<MadeForYouInputs<MadeForYouSong, unknown>, "smartRules">,
  id: SmartRulesId,
): StoredSmartRules | null => ownSmartRules(id, inputs.smartRules?.[id]);

/**
 * What the owner's rules for [id] pick at [inputs.now] from the Library's
 * light rows, in its order, the songs taken out of it left out before the
 * limit (the next song takes their place); null when it follows its original
 * rules, has a newer Wave's rules, or the light rows aren't read yet.
 */
const ownedPick = (
  inputs: Pick<
    MadeForYouInputs<MadeForYouSong, unknown>,
    "now" | "disliked" | "smartRules" | "smartSongs" | "takenOut"
  >,
  id: SmartRulesId,
): SmartSong[] | null => {
  const rules = ownedRules(inputs, id);
  if (rules === null || rules.kind === "newer" || inputs.smartSongs === undefined) return null;
  const songs = withoutTakenOut(
    id,
    inputs.smartSongs,
    inputs.takenOut,
    (song) => song.recordingKey,
  );
  return smartRulesPick(rules.rules, songs, inputs.now, inputs.disliked);
};

/**
 * The editable playlist [id]: its [original] list while it follows its
 * original rules; else what the owner's rules pick, nothing for a newer
 * Wave's rules (rather than a wrong list), and "loading" before the light
 * rows are read.
 */
const ruled = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S, Y>,
  id: SmartRulesId,
  original: MadeForYouPlaylist<S, Y>,
): MadeForYouPlaylist<S, Y> => {
  const rules = ownedRules(inputs, id);
  if (rules === null) return original;
  if (rules.kind === "newer") return { id, status: "ready", songs: [], rules };
  const picked = ownedPick(inputs, id);
  return picked === null
    ? { id, status: "loading", songs: [], rules }
    : { id, status: "ready", songs: withRows<S, Y>(picked, inputs.rows), rules };
};

/** [picked]'s full rows in its order, with their recording keys; one not read yet is left out. */
const withRows = <S extends MadeForYouSong, Y>(
  picked: readonly MadeForYouListening[],
  rows: ReadonlyMap<number, S>,
): MadeForYouEntry<S, Y>[] =>
  picked.flatMap((song) => {
    const row = rows.get(song.id);
    return row === undefined ? [] : [keyed<S, Y>(row, song.recordingKey)];
  });

/** A Library song of a playlist songs are taken out of, with its recording key when it has one. */
const keyed = <S, Y>(track: S, recordingKey: string | null | undefined): MadeForYouEntry<S, Y> =>
  recordingKey == null ? library<S, Y>(track) : { ...library<S, Y>(track), recordingKey };

/**
 * Global top: the chart's places 1 to 50 in its order, each with its place. A
 * row the Library has is the Library's song (the song downloaded from its
 * video first, else the same recording), so it plays the file. A disliked one
 * leaves without a stand-in: the others keep their places. With YT Music off
 * it has no songs, so Home has no card for it; it stays listed for the Smart
 * playlists card to grey (`madeForYouNeedsYouTubeMusic`), and Playlists and
 * the car leave it out (`smartPlaylistsInPlaylists`).
 */
const globalTop = <S extends MadeForYouSong, Y extends MadeForYouStream>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y> => {
  if (!inputs.ytMusic) return { id: "global-top", status: "ready", songs: [] };
  if (inputs.chart === null) return { id: "global-top", status: "loading", songs: [] };
  const { byVideo, byRecording } = inputs.chartCopies;
  const rows = inputs.chart.flatMap(({ position, song }): MadeForYouEntry<S, Y>[] => {
    if (position > GLOBAL_TOP_PLACES || inputs.dislikedStream(song)) return [];
    const copy = byVideo.get(song.videoId) ?? byRecording.get(song.videoId);
    if (copy === undefined) return [{ source: "stream", song, position }];
    return inputs.disliked(copy) ? [] : [{ source: "library", track: copy, position }];
  });
  // Two places can be one song (its official video and its audio, one recording): it
  // stays at its best place, and the other is left empty as for a dislike.
  const best = new Map<string, number>();
  for (const row of rows) {
    const key = entryKey(row);
    best.set(key, Math.min(best.get(key) ?? Infinity, row.position ?? Infinity));
  }
  const songs = rows.filter((row) => best.get(entryKey(row)) === row.position);
  return { id: "global-top", status: "ready", songs };
};

/** What makes [entry] one song in a playlist: its Library id, else its video. */
const entryKey = <S extends MadeForYouSong, Y extends MadeForYouStream>(
  entry: MadeForYouTrack<S, Y>,
): string => (entry.source === "library" ? `#${entry.track.id}` : entry.song.videoId);

/** Just arrived: the Library songs added in the last 30 days, newest first, no limit. */
const justArrived = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y> => {
  const from = justArrivedFrom(inputs.now);
  const keys = inputs.takenOut?.arrivedKeys;
  const songs = withoutTakenOut("just-arrived", inputs.arrived, inputs.takenOut, (song) =>
    keys?.get(song.id),
  )
    .filter((song) => song.addedAt >= from && !inputs.disliked(song))
    .sort(byAdded)
    .map((song) => keyed<S, Y>(song, keys?.get(song.id)));
  return { id: "just-arrived", status: "ready", songs };
};

/** How many artists New releases for you looks at. */
export const RELEASES_FOR_YOU_ARTISTS = 20;

/** The plays New releases for you ranks its artists by at [now]: In your orbit's 14 days. */
export const releasesForYouWindow = (now: number): StatsWindow => inYourOrbitWindow(now);

/**
 * New releases for you's artists, of each artist's [totals] over
 * `releasesForYouWindow` (every credited artist, streamed plays included, as
 * Stats credits them): the 20 with the most counted plays; ties go to more
 * time listened, then the latest play, then the name.
 */
export const releasesForYouArtists = <A extends EntityPlayTotals>(totals: readonly A[]): A[] =>
  rankEntityPlays(totals, RELEASES_FOR_YOU_ARTISTS);

/**
 * Whether New releases for you's lookup is due at [now], after the last one at
 * [lastRunAt] (null before the first): once 24 hours have passed, or the clock
 * went back. Each run ranks its artists again, so they change once a day.
 */
export const releasesForYouDue = (lastRunAt: number | null, now: number): boolean =>
  lastRunAt === null || now - lastRunAt >= DAY || now < lastRunAt;

/**
 * What New releases for you keeps on the phone, unsynced, from its last
 * lookup: when it ran, the releases it gave (`artistReleasesLookup`'s, every
 * artist's together) and the follow feed's hidden releases then.
 */
export interface KeptReleasesForYou {
  readonly ranAt: number;
  readonly releases: readonly FollowRelease[];
  readonly hidden: readonly string[];
}

const KEPT_RELEASES_VERSION = 1;

const isString = (value: unknown): value is string => typeof value === "string";
const isStringOrNull = (value: unknown): value is string | null =>
  value === null || isString(value);
const isNumberOrNull = (value: unknown): value is number | null =>
  value === null || typeof value === "number";
const isStrings = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.every(isString);

const isReleaseSong = (song: unknown): song is ReleaseSong => {
  if (!isRecord(song)) return false;
  return (
    isString(song.videoId) &&
    isString(song.title) &&
    isStrings(song.artists) &&
    isNumberOrNull(song.durationMs) &&
    isStringOrNull(song.artworkUrl)
  );
};

/** Whether [value] is a release as the lookup gives it, with what the page reads. */
const isKeptRelease = (release: unknown): release is FollowRelease => {
  if (!isRecord(release)) return false;
  return (
    isString(release.key) &&
    isString(release.artistKey) &&
    isString(release.title) &&
    (release.type === "single" || release.type === "ep" || release.type === "album") &&
    isString(release.releaseDate) &&
    isStringOrNull(release.artworkUrl) &&
    typeof release.explicit === "boolean" &&
    isStringOrNull(release.browseId) &&
    isStrings(release.videoIds) &&
    isStrings(release.recordingKeys) &&
    (release.songs === undefined ||
      (Array.isArray(release.songs) && release.songs.every(isReleaseSong))) &&
    (release.libraryAlbumId === undefined || isNumberOrNull(release.libraryAlbumId))
  );
};

/** The kept lookup from what [storedKeptReleasesForYou] stored; null for nothing or anything else. */
export const parseKeptReleasesForYou = (stored: string | null): KeptReleasesForYou | null => {
  const { version, ranAt, releases, hidden } = readStoredRecord(stored);
  if (
    version !== KEPT_RELEASES_VERSION ||
    !isFiniteNumber(ranAt) ||
    !Array.isArray(releases) ||
    !isStrings(hidden)
  )
    return null;
  return { ranAt, releases: releases.filter(isKeptRelease), hidden };
};

/** What to store for [kept] (`parseKeptReleasesForYou` reads it back); null for nothing. */
export const storedKeptReleasesForYou = (kept: KeptReleasesForYou | null): string | null =>
  kept === null ? null : JSON.stringify({ version: KEPT_RELEASES_VERSION, ...kept });

const hasLibrarySongs = (release: MadeForYouRelease<unknown, unknown>): boolean =>
  release.library !== null && release.library.length > 0;

/** A release day `2026-12-12` as its local midnight; null for any other shape. */
const releaseDay = (date: string): number | null => {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(date);
  if (parts === null) return null;
  return new Date(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3])).getTime();
};

/**
 * New releases for you: the releases out from local midnight 30 days ago to
 * today, not hidden in the follow feed, newest first (tie: the key), each
 * one's songs in album order, up to 50 songs. A release the Library has plays
 * its files; else YT Music's songs, with YT Music on; else it's left out. A
 * song goes in once: a joint release (kept once for each of its artists) is
 * one release, a song on a single and on its artist's later album goes in
 * under the newer, and a Library song or a video on two releases under the
 * first. A played song stays; a disliked one doesn't.
 */
export const releasesForYouPlaylist = <S extends MadeForYouSong, Y extends MadeForYouStream>(
  inputs: Pick<
    MadeForYouInputs<S, Y>,
    "now" | "releases" | "ytMusic" | "disliked" | "dislikedStream"
  >,
): MadeForYouPlaylist<S, Y> => {
  if (inputs.releases === null) return { id: "releases-for-you", status: "loading", songs: [] };
  const from = localDayStart(inputs.now, RELEASE_DAYS);
  const today = localDayStart(inputs.now);
  const hidden = new Set(inputs.releases.hidden);
  const dated = inputs.releases.releases
    .flatMap((release) => {
      const releasedAt = releaseDay(release.releaseDate);
      return releasedAt === null ||
        releasedAt < from ||
        releasedAt > today ||
        hidden.has(release.key)
        ? []
        : [{ release, releasedAt }];
    })
    .sort((a, b) => b.releasedAt - a.releasedAt || compareNames(a.release.key, b.release.key));
  // A release by several artists the lookup followed is one release, by all of them.
  const byKey = new Map<
    string,
    { release: MadeForYouRelease<S, Y>; releasedAt: number; artistKeys: string[] }
  >();
  for (const { release, releasedAt } of dated) {
    const same = byKey.get(release.key);
    if (same === undefined)
      byKey.set(release.key, { release, releasedAt, artistKeys: [release.artistKey] });
    else {
      if (!same.artistKeys.includes(release.artistKey)) same.artistKeys.push(release.artistKey);
      if (!hasLibrarySongs(same.release) && hasLibrarySongs(release)) same.release = release;
    }
  }
  const seen = new Set<string>();
  const songs: MadeForYouEntry<S, Y>[] = [];
  for (const { release, releasedAt, artistKeys } of byKey.values()) {
    const tracks: readonly MadeForYouReleaseSong<MadeForYouTrack<S, Y>>[] =
      release.library !== null && hasLibrarySongs(release)
        ? release.library.map(({ title, song }) => ({ title, song: library<S, Y>(song) }))
        : inputs.ytMusic && release.ytMusic !== null
          ? release.ytMusic.map(({ title, song }) => ({
              title,
              song: { source: "stream", song } as const,
            }))
          : [];
    let first = true;
    for (const { title, song } of tracks) {
      if (songs.length >= LIST_LIMIT) break;
      const match = recordingMatchTitle(title);
      const keys = [entryKey(song), ...artistKeys.map((artist) => `${artist}\u001f${match}`)];
      if (keys.some((key) => seen.has(key))) continue;
      for (const key of keys) seen.add(key);
      const disliked =
        song.source === "library" ? inputs.disliked(song.track) : inputs.dislikedStream(song.song);
      if (disliked) continue;
      songs.push({ ...song, release: { key: release.key, type: release.type, releasedAt, first } });
      first = false;
    }
  }
  return { id: "releases-for-you", status: "ready", songs };
};

/**
 * Each Throwbacks step that exists at [inputs.now], the most recent first,
 * its songs with their plays that week. A picked song whose row isn't read yet
 * is left out.
 */
const throwbacks = <S extends MadeForYouSong, Y extends MadeForYouStream>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y>[] =>
  throwbackSteps(inputs).map(({ window, ranked }) => ({
    id: window.id,
    status: "ready",
    songs: ranked.slice(0, THROWBACK_LIMIT).flatMap(({ track, plays }): MadeForYouEntry<S, Y>[] => {
      if (track.source === "stream") return [{ ...track, plays }];
      const row = inputs.rows.get(track.track.id);
      return row === undefined ? [] : [{ ...library<S, Y>(row), plays }];
    }),
  }));

/** Every playlist of Made for you by Wave's own rules, in Home's order. */
const fixedPlaylists = <S extends MadeForYouSong, Y extends MadeForYouStream>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y>[] => [
  ...throwbacks<S, Y>(inputs),
  releasesForYouPlaylist(inputs),
  globalTop(inputs),
  {
    id: "forgotten-favorites",
    status: "ready",
    songs: withRows<S, Y>(forgottenPick(inputs), inputs.rows),
  },
  justArrived<S, Y>(inputs),
  {
    id: "never-played",
    status: "ready",
    songs: withRows<S, Y>(neverPlayedPick(inputs), inputs.rows),
  },
];

/**
 * Every playlist of Made for you at [inputs.now], in Home's order, songs or
 * none: Throwbacks' steps that exist (the most recent first), then the others,
 * Forgotten favorites, Just arrived and Never played by the owner's rules
 * when they have some (`smartRules.ts`).
 */
export const madeForYouPlaylists = <S extends MadeForYouSong, Y extends MadeForYouStream = never>(
  inputs: MadeForYouInputs<S, Y>,
): MadeForYouPlaylist<S, Y>[] =>
  fixedPlaylists(inputs).map((playlist) =>
    isSmartRulesId(playlist.id) ? ruled(inputs, playlist.id, playlist) : playlist,
  );

/**
 * Home's Made for you: a card for each playlist with songs, in Home's order;
 * a Throwbacks step needs 5 (one shown in Playlists stays there below 5, not
 * on Home). One that reads the network joins once its first answer came.
 * Empty when none has songs, and then Home leaves the section out.
 */
export const madeForYouHomeCards = <S, Y>(
  playlists: readonly MadeForYouPlaylist<S, Y>[],
): MadeForYouPlaylist<S, Y>[] =>
  playlists.filter(
    (playlist) =>
      playlist.status === "ready" &&
      playlist.songs.length >= (throwbackStepOf(playlist.id) === null ? 1 : THROWBACK_MINIMUM),
  );

/** [id]'s name, in [strings]' language ("Just arrived", "Throwbacks · 1 year ago"). */
export const madeForYouName = (id: MadeForYouId, strings: Catalogue): string => {
  const names = strings.madeForYou.names;
  if (isFixedId(id)) return names[FIXED[id].text];
  const step = stepOf(id);
  return names.throwback(step.unit, step.count);
};

/**
 * What [id]'s Home card shows: a Throwbacks step's card is titled with the
 * step ("1 year ago") over "Throwbacks", so steps side by side don't all
 * truncate to the same words; any other card has its name and no second line
 * of its own.
 */
export const madeForYouCardName = (
  id: MadeForYouId,
  strings: Catalogue,
): { readonly title: string; readonly line: string | null } => {
  if (isFixedId(id)) return { title: madeForYouName(id, strings), line: null };
  const step = stepOf(id);
  return {
    title: strings.madeForYou.throwback.step(step.unit, step.count),
    line: strings.madeForYou.throwback.name,
  };
};

/** A day of a Throwbacks week, as its summary and empty sentence name it. */
const weekDay = (ms: number) => {
  const date = new Date(ms);
  return { day: date.getDate(), month: date.getMonth() + 1, year: date.getFullYear() };
};

/** The Throwbacks step [id]'s week at [now]: its first and last days. */
const weekOf = (id: ThrowbackId, now: number) => {
  const window = throwbackWindow(now, stepOf(id));
  // The last day is the one before the week's end: its midnight, less an hour, is in it.
  return { first: weekDay(window.start), last: weekDay(window.end - 3_600_000) };
};

/**
 * The one line under a playlist's name on its page: where its songs come
 * from. A Throwbacks step's names its week at [now] ("Week of 16–22 Dec
 * 2025"), each end with its year when it isn't [now]'s.
 */
export const madeForYouSummary = (
  id: MadeForYouId,
  strings: Catalogue,
  now: number = Date.now(),
): string => {
  if (isFixedId(id)) return strings.madeForYou.summary[FIXED[id].text];
  const week = weekOf(id, now);
  const thisYear = new Date(now).getFullYear();
  const { first, last } = week;
  return strings.madeForYou.throwback.week({
    first: {
      day: first.day,
      month: first.month === last.month && first.year === last.year ? null : first.month,
      year: first.year === last.year || first.year === thisYear ? null : first.year,
    },
    last: { day: last.day, month: last.month, year: last.year === thisYear ? null : last.year },
  });
};

/**
 * The ✦ line under a playlist's name on its page: what the owner's rules
 * ([stored], one of Forgotten favorites', Just arrived's or Never played's)
 * let in, else `madeForYouSummary`'s line.
 */
export const madeForYouLine = (
  id: MadeForYouId,
  strings: Catalogue,
  now: number = Date.now(),
  stored: StoredSmartRules | null | undefined = null,
): string =>
  (isSmartRulesId(id) ? smartRulesDescription(id, stored, strings) : null) ??
  madeForYouSummary(id, strings, now);

/**
 * Why a playlist is empty, in one sentence; a Throwbacks step's names its week at [now]. One with
 * the owner's rules ([stored], Forgotten favorites', Just arrived's or Never played's) says it
 * from them (`smartRulesEmpty`); with its original rules, phase 1's sentence.
 */
export const madeForYouEmpty = (
  id: MadeForYouId,
  strings: Catalogue,
  now: number = Date.now(),
  stored: StoredSmartRules | null | undefined = null,
): string => {
  const owned = isSmartRulesId(id) ? smartRulesEmpty(id, stored, strings) : null;
  if (owned !== null) return owned;
  if (isFixedId(id)) return strings.madeForYou.empty[FIXED[id].text];
  const { first, last } = weekOf(id, now);
  return strings.madeForYou.throwback.empty(
    { day: first.day, month: first.month === last.month ? null : first.month },
    { day: last.day, month: last.month },
  );
};

/** A release's line before its songs on New releases for you's page: "Single · 12 Dec". */
export const madeForYouReleaseLine = (
  release: Pick<MadeForYouReleaseMark, "type" | "releasedAt">,
  strings: Catalogue,
  language: AppLanguage,
): string => {
  const parts = formatDateParts(language, release.releasedAt, { day: "numeric", month: "short" });
  return strings.madeForYou.releaseLine(
    release.type,
    Number(parts.day),
    (parts.month ?? "").replace(/\.$/u, ""),
  );
};

/**
 * What a playlist reads before its first answer, for the count line its page
 * shows meanwhile ("Getting the chart…"); null for one that reads only the
 * phone, which is never loading.
 */
export const madeForYouLoading = (id: MadeForYouId, strings: Catalogue): string | null => {
  const text = isFixedId(id) ? FIXED[id].loading : null;
  return text === null ? null : strings.madeForYou.loading[text];
};

/**
 * Whether the smart playlist [id] needs YouTube Music: with it off, the
 * playlist leaves Playlists and the car, and its switch is greyed ("Needs
 * YouTube Music"), the choice kept for when it's back on. Such a playlist
 * stays among those that exist today while YouTube Music is off.
 */
export const madeForYouNeedsYouTubeMusic = (id: string): boolean =>
  isFixedId(id) && FIXED[id].needsYouTubeMusic;

/**
 * What each playlist after Throwbacks' steps is: its texts in the catalogue's
 * `madeForYou`, and whether it plays only with YouTube Music on.
 */
const FIXED: Readonly<
  Record<
    FixedId,
    {
      readonly text:
        "releasesForYou" | "globalTop" | "forgottenFavorites" | "justArrived" | "neverPlayed";
      /** Its loading line's key, for one that reads the network. */
      readonly loading: "releasesForYou" | "globalTop" | null;
      readonly needsYouTubeMusic: boolean;
    }
  >
> = {
  "releases-for-you": {
    text: "releasesForYou",
    loading: "releasesForYou",
    needsYouTubeMusic: false,
  },
  "global-top": { text: "globalTop", loading: "globalTop", needsYouTubeMusic: true },
  "forgotten-favorites": { text: "forgottenFavorites", loading: null, needsYouTubeMusic: false },
  "just-arrived": { text: "justArrived", loading: null, needsYouTubeMusic: false },
  "never-played": { text: "neverPlayed", loading: null, needsYouTubeMusic: false },
};
