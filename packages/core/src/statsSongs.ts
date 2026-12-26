/**
 * Stats' Songs page (#2908): five short lists over the last 12 months, each
 * with the songs over its threshold. It reads Wave's own plays only, since an imported play's
 * date is made up, and days and months are the phone's.
 */
import { formatDate } from "./formatting.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";

/** What a skipped share is worked out from. */
export interface EndedPlays {
  /**
   * The plays that ended by themselves or by the listener, uncounted ones included, but for one
   * the listener started again: that is neither skipped nor finished.
   */
  readonly ended: number;
  /** Those of them the listener skipped. */
  readonly skipped: number;
}

/** A song's own plays in the page's 12 months, removed ones left out. */
export interface StatsSongPlays extends EndedPlays {
  readonly songId: number;
  /** Those of them that played to the end. */
  readonly finished: number;
  /** When each counted play started, in no order. */
  readonly countedAt: readonly number[];
}

/** The fewest plays that put a song on any of the lists: a read may leave out a song with fewer. */
export const STATS_SONG_MIN_PLAYS = 3;
/** The fewest ended plays whose skipped or finished share says something. */
const RATED_PLAYS = 5;
/** How many songs a list shows. */
const LISTED = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const SKIPPED = { plays: RATED_PLAYS, share: 0.5 };
const FINISHED = { plays: RATED_PLAYS, share: 0.8 };
const REPEATED_IN_A_DAY = 3;
const DROPPED = { plays: 10, withinMs: 60 * DAY_MS, quietMs: 90 * DAY_MS };
const CLASSIC_MONTHS = 6;

/** Why a song is on its list. */
export type StatsSongReason =
  | { readonly kind: "skipped"; readonly times: number; readonly of: number }
  | { readonly kind: "finished"; readonly times: number; readonly of: number }
  /** [day] is the start of one of that day's plays. */
  | { readonly kind: "repeat"; readonly plays: number; readonly day: number }
  /** The plays of its best 60 days, the first and the last of them. */
  | {
      readonly kind: "dropped";
      readonly plays: number;
      readonly from: number;
      readonly to: number;
    }
  | { readonly kind: "classic"; readonly months: number };

export type StatsSongListKind = StatsSongReason["kind"];

export interface StatsSongList<Song> {
  readonly kind: StatsSongListKind;
  readonly songs: readonly Song[];
}

export interface ListedStatsSong {
  readonly songId: number;
  readonly reason: StatsSongReason;
}

/** A song on a list, and what orders it there: the first number that differs, largest first. */
interface Candidate extends ListedStatsSong {
  readonly order: readonly number[];
}

const rated = (
  kind: "skipped" | "finished",
  { songId, ended, [kind]: times }: StatsSongPlays,
  threshold: { readonly plays: number; readonly share: number },
): Candidate | null =>
  ended >= threshold.plays && times >= ended * threshold.share
    ? { songId, reason: { kind, times, of: ended }, order: [times / ended, ended] }
    : null;

/** The local day with the most of [times] (oldest first), the latest of equals. */
const repeated = (songId: number, times: readonly number[]): Candidate | null => {
  let best = { plays: 0, day: 0 };
  for (let first = 0; first < times.length;) {
    const day = new Date(times[first]!);
    const end = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1).getTime();
    let after = first + 1;
    while (after < times.length && times[after]! < end) after++;
    if (after - first >= best.plays) best = { plays: after - first, day: times[first]! };
    first = after;
  }
  return best.plays >= REPEATED_IN_A_DAY
    ? { songId, reason: { kind: "repeat", ...best }, order: [best.plays, best.day] }
    : null;
};

/** The 60 days with the most of [times] (oldest first), of a song not played since long before [now]. */
const dropped = (songId: number, times: readonly number[], now: number): Candidate | null => {
  const last = times.at(-1);
  if (last === undefined || last >= now - DROPPED.quietMs) return null;
  let best = { plays: 0, from: 0, to: 0 };
  for (let first = 0, at = 0; at < times.length; at++) {
    while (times[at]! - times[first]! > DROPPED.withinMs) first++;
    const plays = at - first + 1;
    if (plays >= best.plays) best = { plays, from: times[first]!, to: times[at]! };
  }
  return best.plays >= DROPPED.plays
    ? { songId, reason: { kind: "dropped", ...best }, order: [best.plays, best.to] }
    : null;
};

/** The months of the year [times] fall in, so the month 12 months ago and this one are one. */
const classic = (songId: number, times: readonly number[]): Candidate | null => {
  if (times.length < CLASSIC_MONTHS) return null;
  const months = new Set(times.map((time) => new Date(time).getMonth())).size;
  return months >= CLASSIC_MONTHS
    ? { songId, reason: { kind: "classic", months }, order: [months, times.length] }
    : null;
};

const compare = (a: Candidate, b: Candidate): number => {
  for (const [at, value] of a.order.entries()) {
    const other = b.order[at]!;
    if (value !== other) return other - value;
  }
  return a.songId - b.songId;
};

/** The page's lists in order, each its first songs; a list with none is left out. */
export const statsSongLists = (
  plays: readonly StatsSongPlays[],
  now: number,
): readonly StatsSongList<ListedStatsSong>[] => {
  const songs = plays.map((song) => ({
    song,
    times: [...song.countedAt].sort((a, b) => a - b),
  }));
  const list = (
    kind: StatsSongListKind,
    pick: (song: StatsSongPlays, times: readonly number[]) => Candidate | null,
  ): StatsSongList<ListedStatsSong> => ({
    kind,
    songs: songs
      .flatMap(({ song, times }) => pick(song, times) ?? [])
      .sort(compare)
      .slice(0, LISTED)
      .map(({ songId, reason }) => ({ songId, reason })),
  });
  return [
    list("skipped", (song) => rated("skipped", song, SKIPPED)),
    list("finished", (song) => rated("finished", song, FINISHED)),
    list("repeat", ({ songId }, times) => repeated(songId, times)),
    list("dropped", ({ songId }, times) => dropped(songId, times, now)),
    list("classic", ({ songId }, times) => classic(songId, times)),
  ].filter(({ songs: listed }) => listed.length > 0);
};

/**
 * The line under a song: "Skipped 9 of 11 times", "14× on November 3", "74× in April and May". As
 * "spoken", for a screen reader, the plays are in full: "14 plays on November 3".
 */
export const statsSongLine = (
  reason: StatsSongReason,
  language: AppLanguage,
  as: "shown" | "spoken" = "shown",
): string => {
  const { stats, statsSongs: text } = catalogueOf(language);
  const played = as === "spoken" ? stats.plays : stats.compactPlays;
  switch (reason.kind) {
    case "skipped":
      return text.skippedTimes(reason.times, reason.of);
    case "finished":
      return text.finishedTimes(reason.times, reason.of);
    case "repeat":
      return text.playsOnDay(
        played(reason.plays),
        formatDate(language, reason.day, { month: "long", day: "numeric" }),
      );
    case "dropped": {
      const [from, to] = [new Date(reason.from), new Date(reason.to)];
      const month = (date: Date) => formatDate(language, date, { month: "long" });
      const apart = (to.getMonth() - from.getMonth() + 12) % 12;
      return apart === 0
        ? text.playsInMonth(played(reason.plays), month(from))
        : apart === 1
          ? text.playsInTwoMonths(played(reason.plays), month(from), month(to))
          : text.playsInMonths(played(reason.plays), month(from), month(to));
    }
    case "classic":
      return text.differentMonths(reason.months);
  }
};
