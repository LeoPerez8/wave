/** Stats' Habits page. Hours come from Recap's `hour` ("6 PM"). */
export const statsHabitsEn = {
  title: "Habits",
  hours: "Hours",
  /** Over the map of hours: the weekday and hour with the most time listened. */
  yourHour: (day: string, hour: string) => `${day} at ${hour} is your time.`,
  /** Under the map, what a tap on an hour says. [artist] is the one heard most then. */
  hourHeard: (day: string, from: string, to: string, time: string, artist: string | null) =>
    `${day}, ${from} to ${to}: ${time}${artist === null ? "" : `, mostly ${artist}`}`,
  hourQuiet: (day: string, from: string, to: string) => `${day}, ${from} to ${to}: no music yet`,
  /** The map as TalkBack reads it. */
  hoursSummary: (day: string, hour: string, time: string) =>
    `Time listened by weekday and hour. Most: ${day} at ${hour}, ${time}`,
  days: "Your year, day by day",
  /** Half a year of the calendar as TalkBack reads it. */
  daysSummary: (from: string, to: string, most: string, time: string) =>
    `Time listened from ${from} to ${to}. Most: ${most}, ${time}`,
  daysQuiet: (from: string, to: string) => `No music from ${from} to ${to}`,
  noneTitle: "Nothing here yet",
  noneMessage: "The days and hours you listen will show here.",
};
