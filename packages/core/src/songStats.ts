/**
 * What a song's stats page shows of its plays (#2907): its figures, its plays by month and by
 * hour, and how often it is heard to the end. A section is absent while it has too little to say.
 */
import { formatDate, formatDateParts, formatNumber } from "./formatting.ts";
import { localDayTitle } from "./localDays.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { recapWindow } from "./recap.ts";
import type { StatsWindow } from "./stats.ts";
import { listDuration } from "./time.ts";

/** A play of the song with Wave, counted or not; imported and removed ones are none. */
export interface SongPlay {
  readonly startedAt: number;
  readonly counted: boolean;
  /** It ended by itself or by the listener, left paused included: not interrupted, nor going on now. */
  readonly ended: boolean;
  /** It ended by playing to the end. */
  readonly finished: boolean;
}

/** What Wave knows of a song's plays, its file's and its streams' together. */
export interface SongStatsInput {
  /** Its counted plays of all time and their time, imported ones included. */
  readonly plays: number;
  readonly listenedMs: number;
  /** Its place among the songs played this year (`songStatsYear`), from 1; null when it wasn't. */
  readonly yearPlace: number | null;
  readonly own: readonly SongPlay[];
  readonly now: number;
}

/** A figure: its value, how it is said, and what it counts. */
export interface SongStatsFigure {
  readonly value: string;
  readonly spoken: string;
  readonly label: string;
}

export interface SongStatsChart {
  /** Counted plays, a bar each. */
  readonly bars: readonly number[];
  readonly axis: readonly string[];
  /** The whole chart in one sentence. */
  readonly summary: string;
}

export interface SongStats {
  readonly facts: readonly SongStatsFigure[];
  readonly months: SongStatsChart | null;
  readonly toTheEnd: { readonly share: number; readonly line: string } | null;
  readonly hours: SongStatsChart | null;
}

/** The fewest plays a chart or a rate says something of. */
const ENOUGH_PLAYS = 5;
const MONTHS = 12;
const HOURS = 24;
/** The hours named under their chart, from its start to its end. */
const NAMED_HOURS = [0, 6, 12, 18, 23];

/** The plays "this year's ranking" ranks: the calendar year's so far, as its Recap counts them. */
export const songStatsYear = (now: number): StatsWindow => ({
  ...recapWindow({ kind: "year", year: new Date(now).getFullYear() }),
  to: now,
});

/** Where the most of [values] is, the first of equals. */
const highest = (values: readonly number[]): number => values.indexOf(Math.max(...values));

/** The day with most of [plays], the latest of equals, by when one of them started. */
const busiestDay = (plays: readonly SongPlay[]): { at: number; plays: number } => {
  const days = new Map<number, number>();
  for (const { startedAt } of plays) {
    const midnight = new Date(startedAt).setHours(0, 0, 0, 0);
    days.set(midnight, (days.get(midnight) ?? 0) + 1);
  }
  let best = { at: 0, plays: 0 };
  for (const [at, count] of days)
    if (count > best.plays || (count === best.plays && at > best.at)) best = { at, plays: count };
  return best;
};

/** The page for a song's plays in [language], or null for a song never played. */
export const songStats = (
  { plays, listenedMs, yearPlace, own, now }: SongStatsInput,
  language: AppLanguage,
): SongStats | null => {
  if (plays === 0) return null;
  const strings = catalogueOf(language);
  const text = strings.songStats;
  const { minutes, hours, minutesSpoken, hoursSpoken } = strings.library;
  const number = (value: number) => formatNumber(language, value);
  const today = new Date(now);
  const counted = own.filter((play) => play.counted);

  /** "Nov 3", with [year] when it is asked for; Portuguese's short months go without their stop. */
  const shortDate = (time: number, year: boolean): string => {
    const date = new Date(time);
    const { month = "" } = formatDateParts(language, date, { month: "short" });
    return text.date(date.getDate(), month.replace(".", ""), year ? date.getFullYear() : null);
  };
  /** A day as a figure: Today, Yesterday or its date. */
  const day = (time: number, label: string): SongStatsFigure => {
    const named = localDayTitle(time, now, language);
    const near = strings.listeningHistory;
    return named === near.today || named === near.yesterday
      ? { value: named, spoken: named, label }
      : {
          value: shortDate(time, true),
          spoken: formatDate(language, time, { month: "long", day: "numeric", year: "numeric" }),
          label,
        };
  };

  const facts: SongStatsFigure[] = [
    {
      value: strings.stats.compactPlays(plays),
      spoken: number(plays),
      label: strings.stats.facts.plays,
    },
    {
      value: listDuration(listenedMs, { minutes, hours }) ?? minutes(0),
      spoken:
        listDuration(listenedMs, { minutes: minutesSpoken, hours: hoursSpoken }) ??
        minutesSpoken(0),
      label: strings.stats.facts.timeListened,
    },
  ];
  if (yearPlace !== null)
    facts.push({
      value: `#${number(yearPlace)}`,
      spoken: number(yearPlace),
      label: text.thisYear,
    });
  if (counted.length > 0) {
    const record = busiestDay(counted);
    if (record.plays > 1)
      facts.push({
        value: strings.stats.compactPlays(record.plays),
        spoken: number(record.plays),
        label: text.record(
          shortDate(record.at, new Date(record.at).getFullYear() !== today.getFullYear()),
        ),
      });
    const starts = counted.map((play) => play.startedAt);
    facts.push(day(Math.min(...starts), text.firstPlay), day(Math.max(...starts), text.lastPlay));
  }

  const monthOf = (date: Date) => date.getFullYear() * MONTHS + date.getMonth();
  const firstMonth = monthOf(today) - (MONTHS - 1);
  const byMonth = Array.from({ length: MONTHS }, () => 0);
  const byHour = Array.from({ length: HOURS }, () => 0);
  for (const { startedAt } of counted) {
    const date = new Date(startedAt);
    byHour[date.getHours()]! += 1;
    const month = monthOf(date) - firstMonth;
    if (month >= 0 && month < MONTHS) byMonth[month]! += 1;
  }
  const monthName = (index: number): string =>
    formatDate(
      language,
      new Date(today.getFullYear(), today.getMonth() - (MONTHS - 1 - index), 1),
      { month: "long", year: "numeric" },
    );
  const inMonths = byMonth.reduce((sum, count) => sum + count, 0);

  const ended = own.filter((play) => play.ended);
  const share = ended.filter((play) => play.finished).length / ended.length;

  return {
    facts,
    months:
      inMonths < ENOUGH_PLAYS
        ? null
        : {
            bars: byMonth,
            axis: byMonth.map((_, index) => monthName(index).charAt(0).toUpperCase()),
            summary: text.monthsSummary(
              monthName(0),
              monthName(MONTHS - 1),
              monthName(highest(byMonth)),
              strings.stats.plays(Math.max(...byMonth)),
            ),
          },
    toTheEnd:
      ended.length < ENOUGH_PLAYS
        ? null
        : { share, line: text.heardInFull(Math.round(share * 100)) },
    hours:
      counted.length < ENOUGH_PLAYS
        ? null
        : {
            bars: byHour,
            axis: NAMED_HOURS.map(text.hour),
            summary: text.hoursSummary(
              text.hour(highest(byHour)),
              strings.stats.plays(Math.max(...byHour)),
            ),
          },
  };
};
