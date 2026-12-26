import type { StatsPeriod } from "../stats.ts";

/** A genre's page in Stats. */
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
};
