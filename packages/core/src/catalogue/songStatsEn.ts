/** A song's stats page, opened from Song Details. */
export const songStatsEn = {
  /** Song Details' button that opens the page. */
  open: "Stats",
  title: "Song stats",
  thisYear: "In this year's ranking",
  /** The most plays in one day, over its [day]: "Most in a day, Nov 3". */
  record: (day: string) => `Most in a day, ${day}`,
  firstPlay: "First play",
  lastPlay: "Last play",
  /** A short date; its [year] is left out for this one. */
  date: (day: number, month: string, year: number | null) =>
    `${month} ${day}${year === null ? "" : `, ${year}`}`,
  months: "Plays by month",
  toTheEnd: "To the end",
  heardInFull: (percent: number) => `Heard in full ${percent}% of the time`,
  hours: "When you play it",
  /** An hour of the day, 0 to 23, as a clock says it: "6 PM". */
  hour: (hour: number) => `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`,
  /** The charts as TalkBack reads them. [most] is a month or an hour, [plays] its count ("4 plays"). */
  monthsSummary: (from: string, to: string, most: string, plays: string) =>
    `Plays by month, ${from} to ${to}. Most: ${most}, ${plays}`,
  hoursSummary: (most: string, plays: string) =>
    `Plays by hour of the day. Most: ${most}, ${plays}`,
};
