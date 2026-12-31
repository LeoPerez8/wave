/**
 * Stats' Habits page: when the listener listens, over this calendar year, its map of hours over
 * the last 12 months, so it has something to say in January. It reads Wave's own
 * plays only, since an imported play's date is made up. A play belongs to the local day and hour
 * it started in, as Recap has it.
 */
import { formatDate } from "./formatting.ts";
import { capitalized } from "./localDays.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { rankPlays, statsWindow, type PlayTotals } from "./stats.ts";
import type { StatsFigure } from "./statsListening.ts";
import { bare, lengths } from "./statsWords.ts";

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

/** What the page is worked out from: the plays from `habitPlaysFrom` to [now], oldest first. */
export interface HabitsInput {
  readonly now: number;
  readonly plays: readonly HabitPlay[];
  readonly artists: readonly HabitArtist[];
  /** The days in a row with music that ended on December 31, however far back they began. */
  readonly runBefore: number;
}

/** Two hours of a weekday, over the last 12 months. */
export interface HabitHours {
  readonly listenedMs: number;
  /** Who was heard most then. */
  readonly artist: string | null;
  /** How many songs its card lists (`habitHourSongs`). */
  readonly songs: number;
}

/** A local calendar day. [playId] is its latest play, where Listening History opens. */
export interface HabitDay {
  readonly start: number;
  readonly listenedMs: number;
  readonly playId: number | null;
}

/**
 * The runs of days with music that touch this year, each of two days or more and at its full
 * length: one that began last year counts from its first day.
 */
export interface HabitStreaks {
  /** The run going on: up to today, or to yesterday while today has no music yet. */
  readonly current: { readonly days: number; readonly today: boolean } | null;
  readonly longest: number;
}

/** A record and when it was set. */
interface HabitRecord {
  /** A moment of the day it was set. */
  readonly at: number;
}

/** The year's records. */
export interface HabitRecords {
  readonly day: HabitRecord & { readonly listenedMs: number };
  /** Plays less than 30 minutes apart, on the day they started. */
  readonly session: HabitRecord & { readonly listenedMs: number };
  /** Null while no artist had 5 plays in a day. */
  readonly artist: (HabitRecord & { readonly plays: number; readonly name: string }) | null;
}

export type HabitPartId = "morning" | "afternoon" | "evening" | "night";

/** A part of the day with the songs played most then. */
export interface HabitPart<Song> {
  readonly id: HabitPartId;
  readonly songs: readonly Song[];
}

export interface HabitSong {
  readonly songId: number;
  readonly countedPlays: number;
}

export interface StatsHabits {
  readonly year: number;
  /** Weekday by hour, down each two hours from Monday; null while too few days were heard. */
  readonly hours: readonly HabitHours[] | null;
  /** Every day from January 1 to today; empty while none was heard. */
  readonly days: readonly HabitDay[];
  /** Null while no two days in a row were heard. */
  readonly streaks: HabitStreaks | null;
  /** Null, as the map, while too few days of the year were heard. */
  readonly records: HabitRecords | null;
  /** The parts of the day with a song, in order; empty while too few days were heard. */
  readonly parts: readonly HabitPart<HabitSong>[];
}

const WEEK = 7;
/** The hours a cell of the map spans. */
const SPAN = 2;
const SPANS = 24 / SPAN;
/** The days with music it takes to call something a habit. */
const ENOUGH_DAYS = 7;
const SESSION_GAP_MS = 30 * 60_000;
/** The plays of an artist in a day that make a record. */
const ARTIST_PLAYS = 5;
/** The parts of the day, each from its hour to the next one's. */
const PARTS: readonly { readonly id: HabitPartId; readonly from: number }[] = [
  { id: "morning", from: 6 },
  { id: "afternoon", from: 12 },
  { id: "evening", from: 18 },
  { id: "night", from: 0 },
];
const PART_HOURS = 6;
/** How many songs a part of the day or an hour of the map shows. */
const LISTED = 5;

/** Monday first, in both languages. */
const weekdayOf = (date: Date): number => (date.getDay() + 6) % WEEK;

/** The start of the calendar year holding [now], which all but the map of hours covers. */
export const habitsFrom = (now: number): number =>
  new Date(new Date(now).getFullYear(), 0, 1).getTime();

/** Where the map of hours begins: the last 12 months, as Stats' period tabs count them. */
const hoursFrom = (now: number): number => statsWindow("year", now).from!;

/** Where the page's plays begin: with the year or the map, whichever goes further back. */
export const habitPlaysFrom = (now: number): number => Math.min(habitsFrom(now), hoursFrom(now));

/** How many local days [plays], oldest first, fall on. */
const daysHeard = (plays: readonly HabitPlay[]): number =>
  new Set(plays.map(({ startedAt }) => new Date(startedAt).toDateString())).size;

/** The [count] local days before [time]'s, the latest first, for a read that counts a run back. */
export const daysBefore = (
  time: number,
  count: number,
): readonly { readonly start: number; readonly end: number }[] => {
  const date = new Date(time);
  const startOf = (ago: number) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate() - ago).getTime();
  return Array.from({ length: count }, (_, index) => ({
    start: startOf(index + 1),
    end: startOf(index),
  }));
};

/**
 * The plays of the map's square [cell]: its two hours on each of its weekdays of the last 12
 * months up to [now], the latest first, by the local calendar. A read looks up only these.
 */
export const habitHourSpans = (
  cell: number,
  now: number,
): readonly { readonly start: number; readonly end: number }[] => {
  const from = hoursFrom(now);
  const today = new Date(now);
  const hour = Math.floor(cell / WEEK) * SPAN;
  const spans: { start: number; end: number }[] = [];
  for (let ago = (weekdayOf(today) - (cell % WEEK) + WEEK) % WEEK; ; ago += WEEK) {
    const at = (hours: number) =>
      new Date(today.getFullYear(), today.getMonth(), today.getDate() - ago, hours).getTime();
    const start = Math.max(from, at(hour));
    const end = Math.min(now + 1, at(hour + SPAN));
    if (at(hour + SPAN) <= from) return spans;
    if (start < end) spans.push({ start, end });
  }
};

const heardDays = ({ now, plays }: Pick<HabitsInput, "now" | "plays">): HabitDay[] => {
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
    songs: new Set<number>(),
  }));
  for (const { startedAt, listenedMs, songId } of plays) {
    const date = new Date(startedAt);
    const cell = cells[Math.floor(date.getHours() / SPAN) * WEEK + weekdayOf(date)]!;
    cell.listenedMs += listenedMs;
    if (songId !== null) cell.songs.add(songId);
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
    return {
      listenedMs: cell.listenedMs,
      artist: most?.name ?? null,
      songs: Math.min(LISTED, cell.songs.size),
    };
  });
};

/**
 * Runs over [days], which has every calendar day, so a day of 23 or 25 hours is still one, the
 * first going on from [runBefore].
 */
const heardStreaks = (days: readonly HabitDay[], runBefore: number): HabitStreaks | null => {
  let longest = 0;
  let run = runBefore;
  let before = 0;
  for (const { playId } of days) {
    before = run;
    run = playId === null ? 0 : run + 1;
    longest = Math.max(longest, run);
  }
  const today = run > 0;
  const current = today ? run : before;
  // On January 1, before any music, the run going on has no day of this year yet.
  longest = Math.max(longest, current);
  if (longest < 2) return null;
  return { current: current < 2 ? null : { days: current, today }, longest };
};

/** The most time listened with less than 30 minutes between a play's end and the next one. */
const longestSession = (plays: readonly HabitPlay[]): HabitRecords["session"] => {
  let best = { at: 0, listenedMs: 0 };
  let session = best;
  let end = -Infinity;
  for (const { startedAt, listenedMs } of plays) {
    if (startedAt - end >= SESSION_GAP_MS) session = { at: startedAt, listenedMs: 0 };
    session = { ...session, listenedMs: session.listenedMs + listenedMs };
    end = Math.max(end, startedAt + listenedMs);
    if (session.listenedMs > best.listenedMs) best = session;
  }
  return best;
};

/** The most plays of one artist in a day of [days]. */
const mostOfAnArtist = (
  plays: readonly HabitPlay[],
  days: readonly HabitDay[],
  artists: ReadonlyMap<number, readonly HabitArtist[]>,
): HabitRecords["artist"] => {
  let best: HabitRecords["artist"] = null;
  let day = 0;
  let counts = new Map<string, number>();
  for (const { startedAt, songId } of plays) {
    while (startedAt >= (days[day + 1]?.start ?? Infinity)) {
      day++;
      counts = new Map();
    }
    for (const { key, name } of (songId === null ? undefined : artists.get(songId)) ?? []) {
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      if (count >= ARTIST_PLAYS && count > (best?.plays ?? 0))
        best = { at: startedAt, plays: count, name };
    }
  }
  return best;
};

/** The songs played most in [plays], ranked as Stats ranks songs: an hour's, or a part of the day's. */
export const habitHourSongs = (plays: readonly HabitPlay[]): readonly HabitSong[] => {
  const songs = new Map<number, PlayTotals>();
  for (const { startedAt, listenedMs, songId } of plays) {
    if (songId === null) continue;
    const song = songs.get(songId);
    songs.set(songId, {
      id: songId,
      sortKey: "",
      countedPlays: (song?.countedPlays ?? 0) + 1,
      listenedMs: (song?.listenedMs ?? 0) + listenedMs,
      latestPlayAt: Math.max(song?.latestPlayAt ?? 0, startedAt),
    });
  }
  return rankPlays([...songs.values()], LISTED).map(({ id, countedPlays }) => ({
    songId: id,
    countedPlays,
  }));
};

const heardParts = (plays: readonly HabitPlay[]): HabitPart<HabitSong>[] => {
  // By six hours of the day, from midnight.
  const heard: HabitPlay[][] = PARTS.map(() => []);
  for (const play of plays)
    heard[Math.floor(new Date(play.startedAt).getHours() / PART_HOURS)]!.push(play);
  return PARTS.flatMap(({ id, from }) => {
    const songs = habitHourSongs(heard[from / PART_HOURS]!);
    return songs.length === 0 ? [] : [{ id, songs }];
  });
};

/** The page's figures, in no language. */
export const statsHabits = (input: HabitsInput): StatsHabits => {
  const { now } = input;
  const since = (from: number) => input.plays.filter(({ startedAt }) => startedAt >= from);
  const plays = since(habitsFrom(now));
  const ofMap = since(hoursFrom(now));
  const days = heardDays({ now, plays });
  const heard = days.filter(({ playId }) => playId !== null).length;
  const enough = heard >= ENOUGH_DAYS;
  const artists = artistsBySong(input.artists);
  const most = days[mostHeard(days)]!;
  return {
    year: new Date(now).getFullYear(),
    hours: daysHeard(ofMap) >= ENOUGH_DAYS ? heardHours(ofMap, artists) : null,
    days: heard === 0 ? [] : days,
    streaks: heardStreaks(days, input.runBefore),
    records: enough
      ? {
          day: { at: most.start, listenedMs: most.listenedMs },
          session: longestSession(plays),
          artist: mostOfAnArtist(plays, days, artists),
        }
      : null,
    parts: enough ? heardParts(plays) : [],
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

/** A square of the map, with the two lines of the label that follows a finger over it. */
export interface HabitHourCell extends HabitCell {
  /** "Friday, 6 PM to 8 PM" */
  readonly when: string;
  /** "2 h 35 min · ERRA" */
  readonly heard: string;
}

export interface HabitHoursView extends HabitGrid {
  readonly cells: readonly HabitHourCell[];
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
        when: text.hourLabel(...when),
        heard:
          listenedMs <= 0
            ? text.hourLabelQuiet
            : [shown(listenedMs), ...(artist === null ? [] : [artist])].join(" · "),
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

/** The runs of days in the listener's language: the one going on, then the longest. */
export const habitStreakFacts = (
  { current, longest }: HabitStreaks,
  language: AppLanguage,
): readonly StatsFigure[] => {
  const text = catalogueOf(language).statsHabits;
  const fact = (days: number, label: string): StatsFigure => {
    const value = text.dayCount(days);
    return { value, spoken: value, label };
  };
  return [
    ...(current === null
      ? []
      : [fact(current.days, current.today ? text.untilToday : text.untilYesterday)]),
    fact(longest, text.longest),
  ];
};

/** A record as the page lists it. */
export interface HabitRecordLine extends StatsFigure {
  /** "Aug 15", and in full for a screen reader. */
  readonly day: string;
  readonly daySpoken: string;
}

/** The records in the listener's language. */
export const habitRecordLines = (
  { day, session, artist }: HabitRecords,
  language: AppLanguage,
): readonly HabitRecordLine[] => {
  const { stats, statsHabits: text, statsListening } = catalogueOf(language);
  const { shown, spoken } = lengths(language);
  const line = (at: number, figure: StatsFigure): HabitRecordLine => ({
    ...figure,
    day: statsListening.axisDay(
      bare(formatDate(language, at, { month: "short" })),
      new Date(at).getDate(),
    ),
    daySpoken: formatDate(language, at, { month: "long", day: "numeric" }),
  });
  const time = ({ at, listenedMs }: HabitRecords["day"], label: string) =>
    line(at, { value: shown(listenedMs), spoken: spoken(listenedMs), label });
  return [
    time(day, text.mostInADay),
    time(session, text.longestSession),
    ...(artist === null
      ? []
      : [
          line(artist.at, {
            value: stats.compactPlays(artist.plays),
            spoken: stats.plays(artist.plays),
            label: text.artistInADay(artist.name),
          }),
        ]),
  ];
};

/** A part of the day as its tab names it, and with its hours for a screen reader. */
export const habitPartName = (
  id: HabitPartId,
  language: AppLanguage,
): { readonly label: string; readonly spoken: string } => {
  const { statsHabits: text, recap } = catalogueOf(language);
  const { from } = PARTS.find((part) => part.id === id)!;
  const label = text.parts[id];
  return {
    label,
    spoken: text.partSpoken(label, recap.hour(from), recap.hour((from + PART_HOURS) % 24)),
  };
};
