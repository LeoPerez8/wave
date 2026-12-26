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
  /** [plays] as Stats counts them, "14×", or as a screen reader says them, "14 plays". */
  playsOnDay: (plays: string, day: string) => `${plays} on ${day}`,
  playsInMonth: (plays: string, month: string) => `${plays} in ${month}`,
  playsInTwoMonths: (plays: string, first: string, second: string) =>
    `${plays} in ${first} and ${second}`,
  playsInMonths: (plays: string, from: string, to: string) => `${plays} from ${from} to ${to}`,
  differentMonths: (months: number) => `Played in ${n(months)} different months`,
  noneTitle: "Nothing here yet",
  noneMessage: "Songs you skip, repeat or keep coming back to will show here.",
};
