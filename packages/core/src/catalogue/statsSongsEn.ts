import { formatNumber } from "../formatting.ts";

const n = (count: number) => formatNumber("en", count);

/** Stats' Songs page. A list's threshold is 5 or more, so no line needs a singular. */
export const statsSongsEn = {
  title: "Songs",
  lists: {
    skipped: "Most skipped",
    finished: "Heard to the end",
    repeat: "On repeat",
    dropped: "Old flames",
    classic: "Personal classics",
  },
  skippedTimes: (times: number, of: number) => `Skipped ${n(times)} of ${n(of)} times`,
  finishedTimes: (times: number, of: number) => `${n(times)} of ${n(of)} times`,
  playsOnDay: (plays: number, day: string) => `${n(plays)}× on ${day}`,
  playsInMonth: (plays: number, month: string) => `${n(plays)}× in ${month}`,
  playsInTwoMonths: (plays: number, first: string, second: string) =>
    `${n(plays)}× in ${first} and ${second}`,
  playsInMonths: (plays: number, from: string, to: string) => `${n(plays)}× from ${from} to ${to}`,
  differentMonths: (months: number) => `Played in ${n(months)} different months`,
  noneTitle: "Nothing here yet",
  noneMessage: "Songs you skip, repeat or keep coming back to will show here.",
};
