import { formatDate, formatDateParts, formatNumber } from "./formatting.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import type { StatsPeriod } from "./stats.ts";
import { bare, lengths } from "./statsWords.ts";

/** A local calendar day, month or year: a bar of Stats' chart of time listened. */
export interface ListeningSpan {
  readonly start: number;
  /** When the next one starts. */
  readonly end: number;
}

/**
 * What was heard with Wave in a span, imported and removed plays left out: the plays Listening
 * History lists. [latestPlayId] is where it opens there; null when nothing was heard.
 */
export interface SpanListening extends ListeningSpan {
  readonly listenedMs: number;
  readonly latestPlayId: number | null;
}

/** What Stats reads for a period's total and chart. */
export interface StatsListeningInput {
  readonly period: StatsPeriod;
  /** The counted plays of the days or months the chart covers and their time, imported ones included. */
  readonly plays: number;
  readonly listenedMs: number;
  readonly spans: readonly SpanListening[];
}

/** A figure of a listening page: its value, how it is said, and what it counts. */
export interface StatsFigure {
  readonly value: string;
  readonly spoken: string;
  readonly label: string;
}

export interface StatsListeningBar {
  readonly value: number;
  /** The play a tap opens Listening History at; null for a bar with nothing heard. */
  readonly playId: number | null;
  /** What a screen reader calls opening it. */
  readonly openLabel: string | undefined;
}

export interface StatsListeningChart {
  readonly bars: readonly StatsListeningBar[];
  readonly axis: readonly string[];
  readonly summary: string;
}

/** Stats' total and chart for a period, in the listener's language. */
export interface StatsListening {
  readonly facts: readonly StatsFigure[];
  readonly chart: StatsListeningChart | null;
}

/** One of the days, months or years with most music. */
export interface StatsMostListened {
  /** "December 25", "December 2026" or "2026". */
  readonly name: string;
  readonly time: string;
  /** What a screen reader calls opening it. */
  readonly openLabel: string;
  readonly playId: number;
}

/** Stats' Time listened page for a period, in the listener's language. */
export interface StatsTimeListened extends StatsListening {
  /** Those with most music, first the most; empty without a chart. */
  readonly most: readonly StatsMostListened[];
}

const DAYS = { week: 7, month: 30 } as const;
const MONTHS = 12;
const MOST_LISTED = 5;

/**
 * The spans a period's chart shows, oldest first, the one holding [now] last: days for 7 and 30
 * days, months for 12 months, and for all time the years since [oldest], Wave's first own play.
 */
export const listeningSpans = (
  period: StatsPeriod,
  now: number,
  oldest: number | null,
): readonly ListeningSpan[] => {
  const today = new Date(now);
  const [year, month, day] = [today.getFullYear(), today.getMonth(), today.getDate()];
  const back = (count: number, at: (ago: number) => Date): ListeningSpan[] =>
    Array.from({ length: count }, (_, index) => ({
      start: at(count - 1 - index).getTime(),
      end: at(count - 2 - index).getTime(),
    }));
  switch (period) {
    case "week":
    case "month":
      return back(DAYS[period], (ago) => new Date(year, month, day - ago));
    case "year":
      return back(MONTHS, (ago) => new Date(year, month - ago, 1));
    case "all":
      return oldest === null
        ? []
        : back(
            Math.max(1, year - new Date(oldest).getFullYear() + 1),
            (ago) => new Date(year - ago, 0, 1),
          );
  }
};

/** A span as a sentence names it: "December 25", "December 2026" or "2026". */
const spanName = (period: StatsPeriod, start: number, language: AppLanguage): string => {
  switch (period) {
    case "week":
    case "month":
      return formatDate(language, start, { month: "long", day: "numeric" });
    case "year":
      return formatDate(language, start, { month: "long", year: "numeric" });
    case "all":
      return String(new Date(start).getFullYear());
  }
};

/** The month [start] falls in as its first letter, under a chart of months. */
export const monthInitial = (start: number, language: AppLanguage): string =>
  formatDate(language, start, { month: "long" }).charAt(0).toUpperCase();

/** What stands under the chart: every day of a week, month and year, or three days of a month. */
const axisOf = (
  period: StatsPeriod,
  spans: readonly ListeningSpan[],
  language: AppLanguage,
): readonly string[] => {
  switch (period) {
    case "week":
      return spans.map(({ start }) => bare(formatDate(language, start, { weekday: "short" })));
    case "month":
      return [0, Math.floor((spans.length - 1) / 2), spans.length - 1].map((index) => {
        const { start } = spans[index]!;
        const { month } = formatDateParts(language, start, { month: "short" });
        return catalogueOf(language).statsListening.axisDay(bare(month), new Date(start).getDate());
      });
    case "year":
      return spans.map(({ start }) => monthInitial(start, language));
    case "all":
      return spans.map(({ start }) => String(new Date(start).getFullYear()));
  }
};

/**
 * The chosen period's total and its chart of time listened; null when nothing was counted. The
 * chart is left out when nothing in it was heard with Wave (only imported plays, whose dates
 * were made up) and while all time is a single year, one bar that says nothing.
 */
export const statsListening = (
  { period, plays, listenedMs, spans }: StatsListeningInput,
  language: AppLanguage,
): StatsListening | null => {
  if (plays === 0) return null;
  const strings = catalogueOf(language);
  const { shown: time, spoken: said } = lengths(language);
  const count = formatNumber(language, plays);
  const most = spans.reduce<SpanListening | undefined>(
    (best, span) => (span.listenedMs > (best?.listenedMs ?? 0) ? span : best),
    undefined,
  );
  const name = (start: number) => spanName(period, start, language);
  return {
    facts: [
      {
        value: time(listenedMs),
        spoken: said(listenedMs),
        label: strings.stats.facts.timeListened,
      },
      { value: count, spoken: count, label: strings.stats.facts.plays },
    ],
    chart:
      most === undefined || spans.length < 2
        ? null
        : {
            bars: spans.map((span) => ({
              value: span.listenedMs,
              playId: span.latestPlayId,
              openLabel:
                span.latestPlayId === null
                  ? undefined
                  : strings.statsListening.open(name(span.start), said(span.listenedMs)),
            })),
            axis: axisOf(period, spans, language),
            summary: strings.statsListening.summary(
              name(spans[0]!.start),
              name(spans.at(-1)!.start),
              name(most.start),
              said(most.listenedMs),
            ),
          },
  };
};

/**
 * The Time listened page: the total and chart Stats shows, the average a day, month or year, and
 * the five with most music. The average is of the chart's bars from the one holding [firstPlay],
 * Wave's first own play ever, so silent days count and the time before Wave doesn't. It is left
 * out while [firstPlay] is undefined, still being read.
 */
export const statsTimeListened = (
  input: StatsListeningInput,
  firstPlay: number | null | undefined,
  language: AppLanguage,
): StatsTimeListened | null => {
  const listening = statsListening(input, language);
  if (listening === null) return null;
  const { chart } = listening;
  const total = listening.facts.slice(0, 1);
  if (chart === null) return { facts: total, chart, most: [] };
  const { shown, spoken } = lengths(language);
  const { period, spans } = input;
  const since = spans.slice(
    Math.max(
      0,
      spans.findIndex(({ end }) => end > (firstPlay ?? 0)),
    ),
  );
  const average = since.reduce((sum, { listenedMs }) => sum + listenedMs, 0) / since.length;
  const most = spans
    .flatMap(({ start, listenedMs }, index) => {
      const { playId, openLabel } = chart.bars[index]!;
      return playId === null || openLabel === undefined
        ? []
        : [
            {
              start,
              listenedMs,
              name: spanName(period, start, language),
              time: shown(listenedMs),
              openLabel,
              playId,
            },
          ];
    })
    .sort((a, b) => b.listenedMs - a.listenedMs || b.start - a.start)
    .slice(0, MOST_LISTED);
  return {
    facts:
      firstPlay === undefined
        ? total
        : [
            ...total,
            {
              value: shown(average),
              spoken: spoken(average),
              label: catalogueOf(language).statsListening.average[period],
            },
          ],
    chart,
    most: most.map(({ name, time, openLabel, playId }) => ({ name, time, openLabel, playId })),
  };
};

/** Home uses the same local days as Stats and keeps silent days on the axis. */
export const homeListeningWeek = (
  { listenedMs, spans }: Pick<StatsListeningInput, "listenedMs" | "spans">,
  language: AppLanguage,
) => {
  const time = lengths(language);
  const peak = Math.max(1, ...spans.map((day) => day.listenedMs));
  const axis = axisOf("week", spans, language);
  return {
    time: time.shown(listenedMs),
    spoken: time.spoken(listenedMs),
    days: spans.map((day, index) => ({
      start: day.start,
      label: axis[index],
      ratio: day.listenedMs / peak,
      spoken: spanName("week", day.start, language) + ", " + time.spoken(day.listenedMs),
    })),
  };
};

/** The opening chart counts imports in its total only. Add raw time before rounding. */
export function listeningReadouts(
  { period, spans, listenedMs, plays }: StatsListeningInput,
  language: AppLanguage,
) {
  const strings = catalogueOf(language);
  const words = strings.statsListening;
  const { spoken } = lengths(language);
  const duration = (ms: number, label: string): StatsFigure => {
    const minutes = ms > 0 ? Math.max(1, Math.round(ms / 60000)) : 0;
    return {
      value: words.clock(
        formatNumber(language, Math.floor(minutes / 60)),
        String(minutes % 60).padStart(2, "0"),
      ),
      spoken: spoken(ms),
      label,
    };
  };
  const daily = period === "week" || period === "month";
  const first = spans[0]?.start;
  const last = spans.at(-1)?.start;
  const name = (start: number) => spanName(period, start, language);
  function range() {
    if (first === undefined || last === undefined) return words.title;
    const sameMonth = daily && new Date(first).getMonth() === new Date(last).getMonth();
    return words.range(
      sameMonth && language === "pt-BR" ? String(new Date(first).getDate()) : name(first),
      name(last),
    );
  }
  const count = formatNumber(language, plays);
  let sum = 0;
  return {
    total: {
      title: range(),
      facts: [
        duration(listenedMs, words.total[period]),
        { value: count, spoken: count, label: strings.stats.facts.plays },
      ],
    },
    points: spans.map(({ start, listenedMs: ms }) => {
      sum += ms;
      const weekday = daily ? formatDate(language, start, { weekday: "long" }) : "";
      const title = weekday
        ? weekday.charAt(0).toUpperCase() + weekday.slice(1) + ", " + name(start)
        : name(start);
      return {
        title,
        facts: [duration(ms, words.span[period]), duration(sum, words.through[period])],
      };
    }),
  };
}
