import type { StatsPeriod } from "../stats.ts";

/** Stats' chart of time listened, under the chosen period's total. */
export const statsListeningEn = {
  range: (from: string, to: string) => `${from} to ${to}`,
  clock: (hours: string, minutes: string) => `${hours} h ${minutes} min`,
  total: { week: "Week total", month: "Period total", year: "Period total", all: "All time" },
  span: { week: "Day total", month: "Day total", year: "Month total", all: "Year total" },
  through: {
    week: "Through this day",
    month: "Through this day",
    year: "Through this month",
    all: "Through this year",
  },
  title: "Time listened",
  /** A day under the chart: "Nov 26". */
  axisDay: (month: string, day: number) => `${month} ${day}`,
  /** The chart as TalkBack reads it. [from], [to] and [most] are days, months or years. */
  summary: (from: string, to: string, most: string, time: string) =>
    `Time listened from ${from} to ${to}. Most: ${most}, ${time}`,
  /** A bar as TalkBack names it: it opens Listening History there. */
  open: (when: string, time: string) => `Open ${when} in Listening History, ${time}`,
  /** On the Time listened page, by period. */
  average: {
    week: "Average a day",
    month: "Average a day",
    year: "Average a month",
    all: "Average a year",
  } satisfies Record<StatsPeriod, string>,
  most: {
    week: "Days with most music",
    month: "Days with most music",
    year: "Months with most music",
    all: "Years with most music",
  } satisfies Record<StatsPeriod, string>,
};
