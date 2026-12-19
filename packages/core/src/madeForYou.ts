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

import type { Catalogue } from "./catalogueEn.ts";
import type { PlayContext } from "./playEvents.ts";

/**
 * A playlist of Made for you, by its fixed id. The ids are what a choice to
 * show one in Playlists will keep, so they never change.
 */
export type MadeForYouId = ThrowbackId | "forgotten-favorites" | "just-arrived" | "never-played";

/**
 * A Throwbacks step's id: `throwback-1m`, `throwback-3m`, `throwback-6m`,
 * `throwback-1y`, `throwback-2y`…
 */
export type ThrowbackId = `throwback-${number}${"m" | "y"}`;

/** The playlists after Throwbacks' steps, in Home's order. */
const MADE_FOR_YOU_IDS: readonly Exclude<MadeForYouId, ThrowbackId>[] = [
  "forgotten-favorites",
  "just-arrived",
  "never-played",
];

/** Whether [id] names a playlist of Made for you (a page opened by a link, say). */
export const isMadeForYouId = (id: string): id is MadeForYouId =>
  (MADE_FOR_YOU_IDS as readonly string[]).includes(id) || throwbackStepOf(id) !== null;

/**
 * The play context kind of a smart playlist; its id is the playlist's. Its
 * plays count like any other, and for none of the owner's playlists (From
 * your library).
 */
export const SMART_PLAY_CONTEXT = "smart";

/** The context a play from the smart playlist [id] records. */
export const smartPlayContext = (id: MadeForYouId): PlayContext => ({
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
 * One song of a playlist, with what its row shows besides the song: a
 * Throwbacks step's counted plays of it that week ("9×").
 */
export type MadeForYouEntry<S, Y> = MadeForYouTrack<S, Y> & { readonly plays?: number };

/**
 * A counted play inside one of Throwbacks' weeks (`throwbackWindows`), of a
 * Library song: whether BlackPlayer's import brought it (its date an
 * estimate) or Wave recorded it.
 */
export interface ThrowbackPlay extends MadeForYouSong {
  readonly at: number;
  readonly imported: boolean;
}

/** What Throwbacks reads: the counted plays of its weeks, and the oldest counted play. */
export interface MadeForYouThrowbacks {
  /** When the oldest counted play started; null with none, and then no step runs. */
  readonly oldestPlayAt: number | null;
  /**
   * The counted plays inside the weeks of `throwbackWindows(now,
   * oldestPlayAt)`. Plays outside them may be among them: the rule leaves them
   * out.
   */
  readonly plays: readonly ThrowbackPlay[];
}

/** What the rules read: the app gathers them in one pass. */
export interface MadeForYouInputs<S extends MadeForYouSong> {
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
  readonly throwbacks?: MadeForYouThrowbacks | undefined;
  /**
   * The ids shown in Playlists (`settings.smartPlaylistsShown`): a Throwbacks
   * step shown there stays below 5 songs, empty too.
   */
  readonly shown?: readonly string[] | undefined;
}

/** A playlist as the rules leave it: its songs in its order. */
export interface MadeForYouPlaylist<S, Y = never> {
  readonly id: MadeForYouId;
  readonly songs: readonly MadeForYouEntry<S, Y>[];
}

const ARRIVED_DAYS = 30;
const FORGOTTEN_MONTHS = 6;
/** How many songs Forgotten favorites and Never played hold at most. */
const LIST_LIMIT = 50;

/** Newest added first, then the id: every order's last tie-break. */
const byAdded = (a: MadeForYouSong, b: MadeForYouSong): number =>
  b.addedAt - a.addedAt || a.id - b.id;

const library = <S, Y>(track: S): MadeForYouTrack<S, Y> => ({ source: "library", track });

/**
 * Where Just arrived starts at [now]: local midnight of today minus 30
 * calendar days, so the list moves on at midnight, daylight saving or not.
 */
export const justArrivedFrom = (now: number): number => {
  const today = new Date(now);
  return new Date(today.getFullYear(), today.getMonth(), today.getDate() - ARRIVED_DAYS).getTime();
};

/** Local midnight of [now]'s day: the day Never played's pick and seed belong to. */
export const madeForYouToday = (now: number): number => {
  const today = new Date(now);
  return new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
};

/**
 * Where Forgotten favorites' activity must end at [now]: local midnight after
 * the day 6 calendar months before today (a day that month lacks becomes its
 * last day: 31 Aug gives 28 Feb), so a song last played or starred that day or
 * earlier is forgotten, and the list moves on at midnight.
 */
export const forgottenFavoritesBefore = (now: number): number => {
  const today = new Date(now);
  const month = today.getMonth() - FORGOTTEN_MONTHS;
  const lastDay = new Date(today.getFullYear(), month + 1, 0).getDate();
  return new Date(today.getFullYear(), month, Math.min(today.getDate(), lastDay) + 1).getTime();
};

/** A song's last activity, for Forgotten favorites: its latest counted play, else its star. */
const lastActivity = (song: MadeForYouListening): number | null =>
  song.lastCountedAt ?? song.starredAt;

/**
 * Forgotten favorites: the favorites whose last activity was 6 calendar
 * months ago or more (yesterday's never-played favorite isn't forgotten),
 * oldest activity first, up to 50.
 */
const forgottenPick = (
  inputs: Pick<MadeForYouInputs<MadeForYouSong>, "now" | "listening" | "disliked">,
): MadeForYouListening[] => {
  const before = forgottenFavoritesBefore(inputs.now);
  return (
    inputs.listening
      .flatMap((song) => {
        const last = lastActivity(song);
        return song.starredAt === null || last === null || last >= before || inputs.disliked(song)
          ? []
          : [{ song, last }];
      })
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
      .sort((a, b) => a.last - b.last || byAdded(a.song, b.song))
      .slice(0, LIST_LIMIT)
      .map(({ song }) => song)
  );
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
  const today = new Date(now);
  const months = step.unit === "month" ? step.count : step.count * 12;
  const month = today.getMonth() - months;
  const lastDay = new Date(today.getFullYear(), month + 1, 0).getDate();
  const day = Math.min(today.getDate(), lastDay);
  return {
    id: throwbackId(step),
    step,
    start: new Date(today.getFullYear(), month, day - 3).getTime(),
    end: new Date(today.getFullYear(), month, day + 4).getTime(),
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

/** One song of a step, as the rule picked it: its plays that week. */
interface ThrowbackPick {
  readonly song: MadeForYouSong;
  readonly plays: number;
}

/**
 * Each Throwbacks step that exists at [inputs.now], the most recent first,
 * with its picks: a step exists while its week holds 5 distinct songs or more
 * (disliked ones out), or while it is shown in Playlists. Month steps count
 * only plays Wave recorded; year steps BlackPlayer's imported plays too. Order:
 * plays that week, most first, then the latest play that week, then newest
 * added and the id; 25 at most.
 */
const throwbackPicks = (
  inputs: Pick<MadeForYouInputs<MadeForYouSong>, "now" | "disliked" | "throwbacks" | "shown">,
): { readonly window: ThrowbackWindow; readonly picks: readonly ThrowbackPick[] }[] => {
  if (inputs.throwbacks === undefined) return [];
  const { oldestPlayAt, plays } = inputs.throwbacks;
  const shown = inputs.shown ?? [];
  return throwbackWindows(inputs.now, oldestPlayAt).flatMap((window) => {
    const tally = new Map<number, { song: MadeForYouSong; plays: number; latest: number }>();
    for (const play of plays) {
      if (play.at < window.start || play.at >= window.end) continue;
      // BlackPlayer's dates are estimates: close enough for a year, not for a month.
      if (play.imported && window.step.unit === "month") continue;
      const seen = tally.get(play.id);
      if (seen === undefined) tally.set(play.id, { song: play, plays: 1, latest: play.at });
      else
        tally.set(play.id, {
          ...seen,
          plays: seen.plays + 1,
          latest: Math.max(seen.latest, play.at),
        });
    }
    const picks = [...tally.values()]
      .filter((pick) => !inputs.disliked(pick.song))
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
      .sort((a, b) => b.plays - a.plays || b.latest - a.latest || byAdded(a.song, b.song))
      .slice(0, THROWBACK_LIMIT)
      .map(({ song, plays: count }) => ({ song, plays: count }));
    return picks.length >= THROWBACK_MINIMUM || shown.includes(window.id)
      ? [{ window, picks }]
      : [];
  });
};

/** A string's hash, an unsigned 32-bit number (FNV-1a): Never played's daily draw. */
const hash = (text: string): number => {
  let value = 0x81_1c_9d_c5;
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01_00_01_93);
  }
  return value >>> 0;
};

/** [ms]'s local day as `2026-12-19`, the same on every phone: Never played's seed. */
const daySeed = (ms: number): string => {
  const date = new Date(ms);
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};

/**
 * Never played: songs with no counted play before today (one first played
 * today stays until tomorrow). Each day's pick scores every candidate
 * `hash(seed + recording key)`, the seed being the local day, and keeps the
 * 50 lowest in that order: the same all day, the same on two phones with the
 * same Library, and a song added mid-day swaps at most one.
 */
const neverPlayedPick = (
  inputs: Pick<MadeForYouInputs<MadeForYouSong>, "now" | "listening" | "disliked">,
): MadeForYouListening[] => {
  const today = madeForYouToday(inputs.now);
  const seed = daySeed(inputs.now);
  return (
    inputs.listening
      .filter(
        (song) =>
          (song.lastCountedAt === null ||
            (song.lastCountedAt >= today && !song.countedBeforeToday)) &&
          !inputs.disliked(song),
      )
      .map((song) => ({ song, score: hash(seed + (song.recordingKey ?? `#${song.id}`)) }))
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
      .sort((a, b) => a.score - b.score || byAdded(a.song, b.song))
      .slice(0, LIST_LIMIT)
      .map(({ song }) => song)
  );
};

/**
 * The Library songs whose full rows Forgotten favorites, Never played and
 * Throwbacks need
 * at [inputs.now], by id, and Throwbacks' steps' (25 a step): bounded by the
 * steps, whatever the Library's size.
 */
export const madeForYouSongsToRead = (
  inputs: Pick<
    MadeForYouInputs<MadeForYouSong>,
    "now" | "listening" | "disliked" | "throwbacks" | "shown"
  >,
): number[] => [
  ...new Set(
    [
      ...throwbackPicks(inputs).flatMap((step) => step.picks.map((pick) => pick.song)),
      ...forgottenPick(inputs),
      ...neverPlayedPick(inputs),
    ].map((song) => song.id),
  ),
];

/** [picked]'s full rows in its order; one not read yet is left out. */
const withRows = <S extends MadeForYouSong, Y>(
  picked: readonly MadeForYouListening[],
  rows: ReadonlyMap<number, S>,
): MadeForYouTrack<S, Y>[] =>
  picked.flatMap((song) => {
    const row = rows.get(song.id);
    return row === undefined ? [] : [library<S, Y>(row)];
  });

/** Just arrived: the Library songs added in the last 30 days, newest first, no limit. */
const justArrived = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S>,
): MadeForYouPlaylist<S, Y> => {
  const from = justArrivedFrom(inputs.now);
  const songs = inputs.arrived
    .filter((song) => song.addedAt >= from && !inputs.disliked(song))
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
    .sort(byAdded)
    .map((song) => library<S, Y>(song));
  return { id: "just-arrived", songs };
};

/**
 * Each Throwbacks step that exists at [inputs.now], the most recent first,
 * its songs with their plays that week. A picked song whose row isn't read yet
 * is left out.
 */
const throwbacks = <S extends MadeForYouSong, Y>(
  inputs: MadeForYouInputs<S>,
): MadeForYouPlaylist<S, Y>[] =>
  throwbackPicks(inputs).map(({ window, picks }) => ({
    id: window.id,
    songs: picks.flatMap(({ song, plays }) => {
      const row = inputs.rows.get(song.id);
      return row === undefined ? [] : [{ ...library<S, Y>(row), plays }];
    }),
  }));

/**
 * Every playlist of Made for you at [inputs.now], in Home's order, songs or
 * none: Throwbacks' steps that exist (the most recent first), then the others.
 */
export const madeForYouPlaylists = <S extends MadeForYouSong, Y = never>(
  inputs: MadeForYouInputs<S>,
): MadeForYouPlaylist<S, Y>[] => [
  ...throwbacks<S, Y>(inputs),
  { id: "forgotten-favorites", songs: withRows<S, Y>(forgottenPick(inputs), inputs.rows) },
  justArrived<S, Y>(inputs),
  { id: "never-played", songs: withRows<S, Y>(neverPlayedPick(inputs), inputs.rows) },
];

/**
 * Home's Made for you: a card for each playlist with songs, in Home's order;
 * a Throwbacks step needs 5 (one shown in Playlists stays there below 5, not
 * on Home). Empty when none has songs, and then Home leaves the section out.
 */
export const madeForYouHomeCards = <S, Y>(
  playlists: readonly MadeForYouPlaylist<S, Y>[],
): MadeForYouPlaylist<S, Y>[] =>
  playlists.filter(
    (playlist) =>
      playlist.songs.length >= (throwbackStepOf(playlist.id) === null ? 1 : THROWBACK_MINIMUM),
  );

/** [id]'s name, in [strings]' language ("Just arrived", "Throwbacks · 1 year ago"). */
export const madeForYouName = (id: MadeForYouId, strings: Catalogue): string => {
  const step = throwbackStepOf(id);
  const names = strings.madeForYou.names;
  return step === null
    ? names[NAME_KEYS[id as Exclude<MadeForYouId, ThrowbackId>]]
    : names.throwback(step.unit, step.count);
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
  const step = throwbackStepOf(id);
  return step === null
    ? { title: madeForYouName(id, strings), line: null }
    : {
        title: strings.madeForYou.throwback.step(step.unit, step.count),
        line: strings.madeForYou.throwback.name,
      };
};

/** A day of a Throwbacks week, as its summary and empty sentence name it. */
const weekDay = (ms: number) => {
  const date = new Date(ms);
  return { day: date.getDate(), month: date.getMonth() + 1, year: date.getFullYear() };
};

/** [id]'s week at [now] when it is a Throwbacks step: its first and last days. */
const weekOf = (id: MadeForYouId, now: number) => {
  const step = throwbackStepOf(id);
  if (step === null) return null;
  const window = throwbackWindow(now, step);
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
  const week = weekOf(id, now);
  if (week === null)
    return strings.madeForYou.summary[NAME_KEYS[id as Exclude<MadeForYouId, ThrowbackId>]];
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

/** Why a playlist is empty, in one sentence; a Throwbacks step's names its week at [now]. */
export const madeForYouEmpty = (
  id: MadeForYouId,
  strings: Catalogue,
  now: number = Date.now(),
): string => {
  const week = weekOf(id, now);
  if (week === null)
    return strings.madeForYou.empty[NAME_KEYS[id as Exclude<MadeForYouId, ThrowbackId>]];
  const { first, last } = week;
  return strings.madeForYou.throwback.empty(
    { day: first.day, month: first.month === last.month ? null : first.month },
    { day: last.day, month: last.month },
  );
};

/** Each id's key in the catalogue's `madeForYou` texts. */
const NAME_KEYS: Readonly<
  Record<Exclude<MadeForYouId, ThrowbackId>, "forgottenFavorites" | "justArrived" | "neverPlayed">
> = {
  "forgotten-favorites": "forgottenFavorites",
  "just-arrived": "justArrived",
  "never-played": "neverPlayed",
};
