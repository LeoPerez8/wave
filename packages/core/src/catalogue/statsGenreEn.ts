import type { StatsPeriod } from "../stats.ts";

/** Stats' Genres page, and a genre's own. */
export const statsGenreEn = {
  /** The Songs and Artists tabs' group, as TalkBack names it. */
  tabs: "Songs or artists",
  /** The line under the title: the genre's share ("56.9%") of the period's plays. */
  shareOf: {
    week: (percent: string) => `${percent} of plays in the last 7 days`,
    month: (percent: string) => `${percent} of plays in the last 30 days`,
    year: (percent: string) => `${percent} of plays in the last 12 months`,
    all: (percent: string) => `${percent} of all plays`,
  } satisfies Record<StatsPeriod, (percent: string) => string>,
  /** On the Genres page, every genre with its share. */
  all: "All genres",
  months: "Genres in 12 months",
  other: "Other",
  /** The chart as a screen reader hears it; [shares] is "Rock 40%, Pop 20%, Other 40%". */
  monthsSummary: (from: string, to: string, shares: string) =>
    `Genres by month, from ${from} to ${to}. Over all of them: ${shares}.`,
  monthsShare: (name: string, percent: number) => `${name} ${percent}%`,
};
