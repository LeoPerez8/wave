/** What Plays counts over, as the rules' texts take it. */
type Window = "allTime" | "days30" | "days90" | "thisYear";

/** " in the last 30 days", " this year"; nothing for all time. */
const over: Readonly<Record<Window, string>> = {
  allTime: "",
  days30: " in the last 30\u00a0days",
  days90: " in the last 90\u00a0days",
  thisYear: " this year",
};

const times = (count: number): string => `${count}\u00a0${count === 1 ? "time" : "times"}`;
const minutes = (count: number): string => `${count}\u00a0min`;
const kbps = (count: number): string => `${count}\u00a0kbps`;

/**
 * Release date, Duration, File quality and Plays in a smart playlist's rules (#2820): their
 * value cards, each rule's row value and how the ✦ line names it.
 */
export const smartSongRulesEn = {
  /** Each card's operator pills. */
  ops: {
    released: { before: "Before", after: "After", between: "Between" },
    duration: { moreThan: "More than", lessThan: "Less than" },
    quality: { lossless: "Lossless", below: "Below", from: "From" },
    plays: { moreThan: "More than", lessThan: "Fewer than" },
  },
  /** Release date's card: its year fields. */
  year: "Year",
  fromYear: "From",
  toYear: "To",
  /** Under Release date's fields while they hold no year. */
  yearHint: "A year, such as 1985",
  /** Duration's and File quality's choices. */
  minutes,
  kbps,
  /** Plays' card: its two groups, and its windows. */
  timesHeading: "Times",
  windowHeading: "Counted over",
  windows: {
    allTime: "All time",
    days30: "Last 30 days",
    days90: "Last 90 days",
    thisYear: "This year",
  },
  /** A rule's row value: "before 1990", "more than 5 min", "below 256 kbps". */
  value: {
    released: {
      before: (year: number) => `before ${year}`,
      after: (year: number) => `after ${year}`,
      between: (from: number, to: number) => `from ${from} to ${to}`,
    },
    duration: {
      moreThan: (count: number) => `more than ${minutes(count)}`,
      lessThan: (count: number) => `less than ${minutes(count)}`,
    },
    quality: {
      lossless: "lossless",
      below: (count: number) => `below ${kbps(count)}`,
      from: (count: number) => `from ${kbps(count)}`,
    },
    plays: {
      moreThan: (count: number, window: Window) => `more than ${times(count)}${over[window]}`,
      lessThan: (count: number, window: Window) => `fewer than ${times(count)}${over[window]}`,
    },
  },
  /** Each rule as the ✦ line names it, lowercase. */
  line: {
    released: {
      before: (year: number) => `released before ${year}`,
      after: (year: number) => `released after ${year}`,
      between: (from: number, to: number) => `released from ${from} to ${to}`,
    },
    duration: {
      moreThan: (count: number) => `longer than ${minutes(count)}`,
      lessThan: (count: number) => `shorter than ${minutes(count)}`,
    },
    quality: {
      lossless: "lossless",
      below: (count: number) => `below ${kbps(count)}`,
      from: (count: number) => `from ${kbps(count)}`,
    },
    plays: {
      moreThan: (count: number, window: Window) =>
        `played more than ${times(count)}${over[window]}`,
      lessThan: (count: number, window: Window) =>
        `played fewer than ${times(count)}${over[window]}`,
    },
  },
};
