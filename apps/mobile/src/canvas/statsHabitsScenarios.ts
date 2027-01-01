import { habitPlaysFrom } from "@wave/core";
import { madeUpSong } from "./historyScenarios";
import { replacePlays } from "./madeUpPlays";
import { releaseNoticeSaid } from "./screenScenarios";
import type { UntargetedScenario } from "./scenarios";
import { waitForControl } from "./waitFor";

/** Fridays at 18h stand out, and mornings on the way to work. */
const HOURS = [8, 13, 18, 21, 9, 18, 16, 20, 1] as const;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** A number from 0 to 1 for [at], the same on every run. */
const noise = (at: number): number => {
  const value = Math.sin(at * 12.9898) * 43_758.5453;
  return value - Math.floor(value);
};

/** The hour map needs twelve months of history even at the start of a calendar year. */
const madeUpYear = (): Promise<void> =>
  replacePlays((recordPlay) => {
    const now = new Date();
    const from = new Date(habitPlaysFrom(now.getTime()));
    for (let day = 0; ; day++) {
      const date = new Date(from.getFullYear(), from.getMonth(), from.getDate() + day);
      if (date > now) return;
      const ago = Math.floor((now.getTime() - date.getTime()) / DAY);
      // The run going on began after a day without music, and one day is all one artist's.
      const oneArtist = ago === 52;
      const plays =
        ago === 36 || noise(day) < 0.03 ? 0 : oneArtist ? 27 : 1 + Math.floor(noise(day + 500) * 4);
      for (let at = 0; at < plays; at++) {
        const hour = oneArtist ? 14 : HOURS[Math.floor(noise(day * 7 + at) * HOURS.length)]!;
        const startedAt = date.setHours(hour, at * (oneArtist ? 4 : 11), 0, 0);
        const minutes = oneArtist
          ? 4
          : (hour === 18 && date.getDay() === 5 ? 40 : 6) + noise(day + at * 31) * 30;
        const song = oneArtist ? 0 : Math.floor(noise(day * 3 + at) * 9);
        if (startedAt < now.getTime())
          recordPlay(
            { ...madeUpSong(song), videoId: `canvas-habits-${song}` },
            startedAt,
            Math.round(minutes * MINUTE),
          );
      }
    }
  });

const scenario = (
  name: string,
  shows: string,
  open: () => Promise<void> = async () => {},
): UntargetedScenario => ({
  name,
  route: "/library/stats/habits",
  target: null,
  shows,
  open: async () => {
    await releaseNoticeSaid();
    await madeUpYear();
    await open();
  },
});

/** The map of hours, once drawn. */
const hoursGrid = async (name: string): Promise<HTMLElement> => {
  const { currentLocalisation } = await import("@/localisation/localisation");
  const { statsHabits } = currentLocalisation().strings;
  const start = statsHabits.hoursSummary("", "", "").split(".")[0]!;
  return waitForControl(
    () => document.querySelector<HTMLElement>(`[aria-label^="${start}"]`),
    name,
  );
};

/** Stats › Habits (#2910), over a made-up year. */
export const STATS_HABITS_SCENARIOS: readonly UntargetedScenario[] = [
  scenario("stats-habits", "Stats' Habits page over a made-up year."),
  scenario("stats-habits-hour", "Habits' map with an hour tapped: what it says is under it.", () =>
    hoursGrid("stats-habits-hour").then(async (grid) => {
      const { width, height, left, top } = grid.getBoundingClientRect();
      // Friday at 18h: the tenth of twelve squares across, the fifth of seven down.
      const at = {
        clientX: left + width * (9.5 / 12),
        clientY: top + height * (4.5 / 7),
        bubbles: true,
      };
      const square = grid.firstElementChild!;
      for (const type of ["mousedown", "mouseup", "click"])
        square.dispatchEvent(new MouseEvent(type, at));
    }),
  ),
];
