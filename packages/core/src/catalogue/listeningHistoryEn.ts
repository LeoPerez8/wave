import { formatNumber } from "../formatting.ts";

/** Listening History: its day headers and states. */
export const listeningHistoryEn = {
  today: "Today",
  yesterday: "Yesterday",
  empty: "No listening history yet.",
  failed: "Couldn't load listening history.",
  tryAgain: "Try again",
  /** A play whose song left no title. */
  unknownSong: "Unknown song",
  /** A search result's icon, opening the full history at that play. */
  goToMoment: "Go to this moment",
  /** The head of the card of months a day's heading opens. */
  goTo: "Go to",
  previousMonth: "Previous month",
  nextMonth: "Next month",
  /** A day's heading to a screen reader: the day, then what a tap does. */
  goToMonth: (day: string): string => `${day}, go to a month`,
  /** The desktop table's column for when each play started. */
  timeColumn: "Time",
  /** The toast after [count] plays were removed, offering Undo. */
  playsRemoved: (count: number): string =>
    count === 1 ? "Play removed" : `${formatNumber("en", count)} plays removed`,
  /** Alert titles: a removal, or its Undo, that couldn't be saved. */
  couldntRemove: (count: number): string =>
    count === 1 ? "Couldn't remove the play" : "Couldn't remove the plays",
  couldntRestore: (count: number): string =>
    count === 1 ? "Couldn't bring the play back" : "Couldn't bring the plays back",
};
