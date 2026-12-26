/**
 * Stats' Habits page: when the listener listens, over this calendar year. It reads Wave's own
 * plays only, since an imported play's date is made up. A play belongs to the local day and hour
 * it started in, as Recap has it.
 */
import { formatDate } from "./formatting.ts";
import { capitalized } from "./localDays.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { listDuration } from "./time.ts";

/** A counted play of Wave's own. */
export interface HabitPlay {
  readonly id: number;
  readonly startedAt: number;
  readonly listenedMs: number;
  /** Null until a synced play's song is known. */
  readonly songId: number | null;
}

/** An artist a song counts for. */
export interface HabitArtist {
  readonly songId: number;
  readonly key: string;
  readonly name: string;
}

/** What the page is worked out from: this year's plays up to [now], oldest first. */
export interface HabitsInput {
  readonly now: number;
  readonly plays: readonly HabitPlay[];
  readonly artists: readonly HabitArtist[];
}

/** Two hours of a weekday, over the year. */
export interface HabitHours {
  readonly listenedMs: number;
  /** Who was heard most then. */
  readonly artist: string | null;
}

/** A local calendar day. [playId] is its latest play, where Listening History opens. */
export interface HabitDay {
  readonly start: number;
  readonly listenedMs: number;
  readonly playId: number | null;
}

export interface StatsHabits {
  readonly year: number;
  /** Weekday by hour, down each two hours from Monday; null while too few days were heard. */
  readonly hours: readonly HabitHours[] | null;
  /** Every day from January 1 to today; empty while none was heard. */
  readonly days: readonly HabitDay[];
}

const WEEK = 7;
/** The hours a cell of the map spans. */
const SPAN = 2;
const SPANS = 24 / SPAN;
/** The days with music it takes to call something a habit. */
const ENOUGH_DAYS = 7;

/** Monday first, in both languages. */
const weekdayOf = (date: Date): number => (date.getDay() + 6) % WEEK;

/** The start of the calendar year holding [now], where the page's plays begin. */
export const habitsFrom = (now: number): number =>
  new Date(new Date(now).getFullYear(), 0, 1).getTime();

const heardDays = ({ now, plays }: HabitsInput): HabitDay[] => {
  const year = new Date(now).getFullYear();
  const days: HabitDay[] = [];
  let at = 0;
  for (let start = habitsFrom(now); start <= now;) {
    const end = new Date(year, 0, days.length + 2).getTime();
    let listenedMs = 0;
    let playId: number | null = null;
    for (; at < plays.length && plays[at]!.startedAt < end; at++) {
      listenedMs += plays[at]!.listenedMs;
      playId = plays[at]!.id;
    }
    days.push({ start, listenedMs, playId });
    start = end;
  }
  return days;
};

/** Each song's artists. */
const artistsBySong = (artists: readonly HabitArtist[]): ReadonlyMap<number, HabitArtist[]> => {
  const bySong = new Map<number, HabitArtist[]>();
  for (const artist of artists) {
    const listed = bySong.get(artist.songId);
    if (listed === undefined) bySong.set(artist.songId, [artist]);
    else listed.push(artist);
  }
  return bySong;
};

const heardHours = (
  plays: readonly HabitPlay[],
  artists: ReadonlyMap<number, readonly HabitArtist[]>,
): HabitHours[] => {
  const cells = Array.from({ length: SPANS * WEEK }, () => ({
    listenedMs: 0,
    artists: new Map<string, { name: string; listenedMs: number }>(),
  }));
  for (const { startedAt, listenedMs, songId } of plays) {
    const date = new Date(startedAt);
    const cell = cells[Math.floor(date.getHours() / SPAN) * WEEK + weekdayOf(date)]!;
    cell.listenedMs += listenedMs;
    for (const { key, name } of (songId === null ? undefined : artists.get(songId)) ?? []) {
      const heard = cell.artists.get(key);
      if (heard === undefined) cell.artists.set(key, { name, listenedMs });
      else heard.listenedMs += listenedMs;
    }
  }
  return cells.map((cell) => {
    let most: { name: string; listenedMs: number } | null = null;
    for (const artist of cell.artists.values())
      if (most === null || artist.listenedMs > most.listenedMs) most = artist;
    return { listenedMs: cell.listenedMs, artist: most?.name ?? null };
  });
};

/** The page's figures, in no language. */
export const statsHabits = (input: HabitsInput): StatsHabits => {
  const { now, plays } = input;
  const days = heardDays(input);
  const heard = days.filter(({ playId }) => playId !== null).length;
  return {
    year: new Date(now).getFullYear(),
    hours: heard < ENOUGH_DAYS ? null : heardHours(plays, artistsBySong(input.artists)),
    days: heard === 0 ? [] : days,
  };
};

/** A square of the map or the calendar. */
export interface HabitCell {
  /** How much of the theme's primary colour it takes, 0 to 1 (`chartShade`). */
  readonly shade: number;
  /** What it says: a line under the map, or what a screen reader hears. */
  readonly said: string;
  /** The play a tap on a day opens Listening History at. */
  readonly playId?: number | null;
}

/** A grid of squares, down each column of seven days; null where the calendar has no day. */
export interface HabitGrid {
  readonly cells: readonly (HabitCell | null)[];
  /** Labels over it, evenly spread. */
  readonly axis: readonly string[];
  readonly summary: string;
}

export interface HabitHoursView extends HabitGrid {
  readonly cells: readonly HabitCell[];
  /** "Friday at 6 PM is your time." */
  readonly line: string;
  readonly weekdays: readonly string[];
  /** The square listened most. */
  readonly best: number;
}

/** An empty square stays in sight, and a heard one stands apart from it. */
const EMPTY_SHADE = 0.08;
const HEARD_SHADE = 0.2;
const shadeOf = (listenedMs: number, most: number): number =>
  listenedMs <= 0 ? EMPTY_SHADE : HEARD_SHADE + (1 - HEARD_SHADE) * (listenedMs / most);

/** The index of the most listened of [entries], the first of equals. */
const mostHeard = (entries: readonly { readonly listenedMs: number }[]): number =>
  entries.reduce(
    (best, entry, at) => (entry.listenedMs > entries[best]!.listenedMs ? at : best),
    0,
  );

const lengths = (language: AppLanguage) => {
  const { minutes, hours, minutesSpoken, hoursSpoken } = catalogueOf(language).library;
  return {
    shown: (ms: number) => listDuration(ms, { minutes, hours }) ?? minutes(0),
    spoken: (ms: number) =>
      listDuration(ms, { minutes: minutesSpoken, hours: hoursSpoken }) ?? minutesSpoken(0),
  };
};

/** Short names without the full stop Portuguese ends them with: they stand alone. */
const bare = (name: string): string => name.replace(".", "");

/** The map of hours in the listener's language. */
export const habitHoursView = (
  hours: readonly HabitHours[],
  language: AppLanguage,
): HabitHoursView => {
  const { statsHabits: text, recap } = catalogueOf(language);
  const { shown, spoken } = lengths(language);
  // A week that starts on a Monday, for its names.
  const weekday = (day: number, length: "long" | "short") =>
    formatDate(language, new Date(2024, 0, 1 + day), { weekday: length });
  const names = Array.from({ length: WEEK }, (_, day) =>
    capitalized(weekday(day, "long").replace("-feira", "")),
  );
  const best = mostHeard(hours);
  const most = hours[best]!.listenedMs;
  const at = [names[best % WEEK]!, recap.hour(Math.floor(best / WEEK) * SPAN)] as const;
  return {
    best,
    line: text.yourHour(...at),
    axis: [0, 6, 12, 18].map(recap.hour),
    weekdays: names.map((_, day) => bare(weekday(day, "short"))),
    summary: text.hoursSummary(...at, spoken(most)),
    cells: hours.map(({ listenedMs, artist }, index) => {
      const from = Math.floor(index / WEEK) * SPAN;
      const when = [
        names[index % WEEK]!,
        recap.hour(from),
        recap.hour((from + SPAN) % 24),
      ] as const;
      return {
        shade: shadeOf(listenedMs, most),
        said:
          listenedMs <= 0
            ? text.hourQuiet(...when)
            : text.hourHeard(...when, shown(listenedMs), artist),
      };
    }),
  };
};

const HALF = 6;
/** The weeks the half of [year] from month [from] touches. */
const halfWeeks = (year: number, from: number): number =>
  Math.ceil((weekdayOf(new Date(year, from, 1)) + daysIn(year, from)) / WEEK);
const daysIn = (year: number, from: number): number =>
  Math.round((Date.UTC(year, from + HALF, 1) - Date.UTC(year, from, 1)) / 86_400_000);

/** The calendar in the listener's language: a grid for each half of the year that has begun. */
export const habitDaysView = (
  { year, days }: Pick<StatsHabits, "year" | "days">,
  language: AppLanguage,
): readonly HabitGrid[] => {
  const { statsHabits: text, statsListening } = catalogueOf(language);
  const { spoken } = lengths(language);
  const date = (time: number) => formatDate(language, time, { month: "long", day: "numeric" });
  const most = days[mostHeard(days)]?.listenedMs ?? 0;
  // One number of weeks for both halves, so their squares are one size.
  const weeks = Math.max(halfWeeks(year, 0), halfWeeks(year, HALF));
  return [0, HALF].flatMap((from): HabitGrid[] => {
    const first = new Date(year, from, 1);
    const next = new Date(year, from + HALF, 1).getTime();
    const half = days.filter(({ start }) => start >= first.getTime() && start < next);
    if (half.length === 0) return [];
    const lead = weekdayOf(first);
    const top = half[mostHeard(half)]!;
    const span = [date(half[0]!.start), date(half.at(-1)!.start)] as const;
    return [
      {
        axis: Array.from({ length: HALF }, (_, month) =>
          bare(formatDate(language, new Date(year, from + month, 1), { month: "short" })),
        ),
        summary:
          top.playId === null
            ? text.daysQuiet(...span)
            : text.daysSummary(...span, date(top.start), spoken(top.listenedMs)),
        cells: Array.from({ length: weeks * WEEK }, (_, index) => {
          const day = half[index - lead];
          return day === undefined
            ? null
            : {
                shade: shadeOf(day.listenedMs, most),
                playId: day.playId,
                said: statsListening.open(date(day.start), spoken(day.listenedMs)),
              };
        }),
      },
    ];
  });
};
