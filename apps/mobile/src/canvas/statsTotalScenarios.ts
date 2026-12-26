/**
 * Stats' total and chart of time listened (#2905), over made-up plays: every day of the last five
 * weeks but one, then a few in the middle of each month before, two years back.
 */
import { statsPeriods, type StatsPeriod } from "@wave/core";

import { madeUpSong } from "./historyScenarios";
import { replacePlays } from "./madeUpPlays";
import { releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

const MINUTE = 60_000;
const DAYS = 35;
const QUIET_DAY = 12;
const MONTHS = 26;
const SONGS = 12;

/** Replaces the canvas's plays with the made-up ones. */
const saveMadeUpPlays = (): Promise<void> =>
  replacePlays((recordPlay) => {
    let played = 0;
    const record = (startedAt: number, minutes: number): void => {
      // Some songs come round more than others, so the rankings have an order.
      const song = (played * played) % SONGS;
      const videoId = `canvas-stats-${song}`;
      recordPlay({ ...madeUpSong(song), videoId }, startedAt, minutes * MINUTE);
      played++;
    };
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    for (let ago = 0; ago < DAYS; ago++) {
      if (ago === QUIET_DAY) continue;
      const day = new Date(midnight);
      day.setDate(day.getDate() - ago);
      // Just past midnight, so today's plays are never ahead of the clock.
      for (let play = 0; play < 3; play++)
        record(day.getTime() + play * 1000, 8 + ((ago * 29 + play * 17) % 41));
    }
    for (let back = 2; back < MONTHS; back++) {
      const day = new Date(midnight);
      day.setMonth(day.getMonth() - back, 15);
      for (let play = 0; play < 3; play++)
        record(day.getTime() + play * 1000, 60 + ((back * 53 + play * 31) % 240));
    }
  });

/** Stats over the made-up plays, on [period], chosen by its tab. */
const total = (period: StatsPeriod, shows: string): UntargetedScenario => ({
  name: period === "month" ? "stats-total" : `stats-total-${period}`,
  route: "/library/stats",
  target: null,
  shows,
  open: async () => {
    await releaseNoticeSaid();
    await saveMadeUpPlays();
    const { currentLocalisation } = await import("@/localisation/localisation");
    const { label } = statsPeriods(currentLocalisation().strings).find(({ id }) => id === period)!;
    const tab = await waitForControl(
      () => document.querySelector<HTMLElement>(`[role="tab"][aria-label="${label}"]`),
      "stats-total",
    );
    tab.click();
  },
});

export const STATS_TOTAL_SCENARIOS: readonly UntargetedScenario[] = [
  total("month", "Stats' total and time listened, a bar a day for 30 days, one of them empty."),
  total("week", "The same for 7 days, each bar's weekday under it."),
  total("year", "The same for 12 months, a bar a month."),
  total("all", "The same for all time, a bar a year."),
];
