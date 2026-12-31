import { formatNumber } from "../formatting.ts";

const n = (count: number) => formatNumber("en", count);

/** Stats' Habits page. Hours come from Recap's `hour` ("6 PM"). */
export const statsHabitsEn = {
  title: "Habits",
  hours: "Map of hours",
  /** Over the map of hours: the weekday and hour with the most time listened. */
  yourHour: (day: string, hour: string) => `${day} at ${hour} is your time.`,
  /** Under the map, what a tap on an hour says. [artist] is the one heard most then. */
  hourHeard: (day: string, from: string, to: string, time: string, artist: string | null) =>
    `${day}, ${from} to ${to}: ${time}${artist === null ? "" : `, mostly ${artist}`}`,
  hourQuiet: (day: string, from: string, to: string) => `${day}, ${from} to ${to}: no music yet`,
  /** Over the finger sliding on the map: the hour, over how long and who, or that it was silent. */
  hourLabel: (day: string, from: string, to: string) => `${day}, ${from} to ${to}`,
  hourLabelQuiet: "No music yet",
  /** The map as TalkBack reads it. */
  hoursSummary: (day: string, hour: string, time: string) =>
    `Time listened by weekday and hour. Most: ${day} at ${hour}, ${time}`,
  days: "Your year, day by day",
  /** Half a year of the calendar as TalkBack reads it. */
  daysSummary: (from: string, to: string, most: string, time: string) =>
    `Time listened from ${from} to ${to}. Most: ${most}, ${time}`,
  daysQuiet: (from: string, to: string) => `No music from ${from} to ${to}`,
  streak: "Streak",
  /** A run of days, two or more. */
  dayCount: (days: number) => `${n(days)} days`,
  untilToday: "In a row, until today",
  untilYesterday: "In a row, until yesterday",
  longest: "Longest",
  records: "Records",
  mostInADay: "Most music in a day",
  longestSession: "Longest session",
  artistInADay: (artist: string) => `${artist} in a day`,
  partsOfDay: "Parts of the day",
  parts: { morning: "Morning", afternoon: "Afternoon", evening: "Evening", night: "Night" },
  /** A part of the day as TalkBack reads its tab: "Morning, 6 AM to 12 PM". */
  partSpoken: (part: string, from: string, to: string) => `${part}, ${from} to ${to}`,
  noneTitle: "Nothing here yet",
  noneMessage: "The days and hours you listen will show here.",
};
