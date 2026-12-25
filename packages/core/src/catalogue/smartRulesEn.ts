import { smartSongRulesEn } from "./smartSongRulesEn.ts";

/** A period's unit, as the owner's rules count it. */
type Unit = "day" | "week" | "month" | "year";

/** "1 week", "3 months", "30 days": a period, kept together. */
const period = (count: number, unit: Unit): string =>
  `${count}\u00a0${unit}${count === 1 ? "" : "s"}`;

/** "the last week", "the last 3 months". */
const lastPeriod = (count: number, unit: Unit): string =>
  count === 1 ? `the last ${unit}` : `the last ${period(count, unit)}`;

/**
 * The owner's rules for a smart playlist (phase 2, spec #2816): the editor,
 * its Add Rule and value cards, each rule's row and the ✦ line that
 * describes them.
 */
export const smartRulesEn = {
  /** The page's menu: opens the editor. */
  editRules: "Edit Rules",
  /** The page's menu, while the rules aren't Wave's own: back to them. */
  restoreOriginal: "Restore Original",
  /** The ✦ line's end, for screen readers: it opens the editor. */
  lineHint: "Opens the rules",
  /** The editor's top left: leaves it. */
  cancel: "Cancel",
  save: "Save",
  /** Over All rules / Any rule. */
  matchLead: "Songs that match",
  match: { all: "All rules", any: "Any rule" },
  addRule: "Add Rule",
  /** The limit's row: how many songs it holds and which stay. */
  limit: "Limit",
  noLimit: "No limit",
  keep: {
    mostPlayed: "Most played",
    leastPlayed: "Least played",
    newestAdded: "Most recently added",
    playedLongestAgo: "Played longest ago",
    random: "Random",
  },
  /** The limit card's heading over which songs stay: "Keep the" Most played. */
  keepLead: "Keep the",
  /** A count on the limit card: "25". */
  limitCount: (count: number) => `${count}`,
  /** The limit row's value: "50 · Random". */
  limitValue: (count: number, keep: string) => `${count} · ${keep}`,
  /** The editor's live line: "Now: 38 songs · 2 h 41 min". */
  now: (songs: string) => `Now: ${songs}`,
  /** A rule's remove button, for screen readers. */
  removeRule: (field: string) => `Remove the ${field} rule`,
  /** Back or Cancel with changes not saved. */
  leave: {
    title: "Discard your changes?",
    message: "The rules stay as they were.",
    discard: "Discard",
    keepEditing: "Keep Editing",
  },
  /** Add Rule's groups. */
  groups: { song: "The song", listening: "Your listening" },
  /** Each field's name: Add Rule's rows, and a rule row's first part. */
  fields: {
    genre: "Genre",
    artist: "Artist",
    album: "Album",
    released: "Release date",
    duration: "Duration",
    quality: "File quality",
    favorite: "Favorite",
    plays: "Plays",
    lastPlayed: "Last played",
    added: "Date added",
  },
  /** Under a field Add Rule lists but this Wave can't add yet. */
  soon: "Coming soon",
  /** Favorite's row value, and its card's two choices. */
  favorite: {
    is: "Yes",
    isNot: "No",
    choose: { is: "Is a favorite", isNot: "Isn't a favorite" },
  },
  /** The time card's operator pills. */
  ops: {
    lastPlayed: { moreThan: "More than", inTheLast: "In the last", never: "Never played" },
    added: { inTheLast: "In the last", moreThan: "More than" },
    /** Genre's, Artist's and Album's card. */
    list: { is: "Is", isNot: "Is not" },
  },
  /**
   * A list rule's values as its row and the ✦ line name them: the first ones,
   * then how many more ("Rock, Pop and 4 more").
   */
  listed: (names: readonly string[], more: number) =>
    more === 0 ? names.join(", ") : `${names.join(", ")} and ${more} more`,
  /** A period: "1 week", "3 months". */
  period,
  /** A time rule's row value: "more than 6 months ago", "in the last week", "never". */
  value: {
    moreThan: (count: number, unit: Unit) => `more than ${period(count, unit)} ago`,
    inTheLast: (count: number, unit: Unit) => `in ${lastPeriod(count, unit)}`,
    never: "never",
    /** A list rule's row value: "is Rock, Pop", "is not Christmas". */
    is: (values: string) => `is ${values}`,
    isNot: (values: string) => `is not ${values}`,
  },
  /** The time card's confirm. */
  ok: "OK",
  /** Each rule as the ✦ line names it, lowercase; the line capitalises its first. */
  line: {
    favorite: { is: "favorite", isNot: "not a favorite" },
    lastPlayed: {
      moreThan: (count: number, unit: Unit) => `played more than ${period(count, unit)} ago`,
      inTheLast: (count: number, unit: Unit) => `played in ${lastPeriod(count, unit)}`,
      never: "never played",
    },
    added: {
      inTheLast: (count: number, unit: Unit) => `added in ${lastPeriod(count, unit)}`,
      moreThan: (count: number, unit: Unit) => `added more than ${period(count, unit)} ago`,
    },
    genre: {
      is: (values: string) => `genre is ${values}`,
      isNot: (values: string) => `genre is not ${values}`,
    },
    artist: {
      is: (values: string) => `artist is ${values}`,
      isNot: (values: string) => `artist is not ${values}`,
    },
    album: {
      is: (values: string) => `album is ${values}`,
      isNot: (values: string) => `album is not ${values}`,
    },
    /** Between two rules: all of them, or any one. */
    all: " · ",
    any: " or ",
  },
  /** Release date, Duration, File quality and Plays (#2820). */
  song: smartSongRulesEn,
  /** The ✦ line of a playlist whose rules come from a newer Wave. */
  newer: "This playlist uses a newer rule",
  /**
   * Why a playlist with the owner's rules is empty (#2822): the rules joined, each as the ✦ line
   * names it unless [rule] gives the words that read after "There's no song in your Library".
   */
  empty: {
    sentence: (rules: string) => `There's no song in your Library ${rules}.`,
    /** Between the last two rules, for all of them or any one; commas before. */
    all: " and ",
    any: " or ",
    rule: {
      favorite: { is: "that's a favorite", isNot: "that isn't a favorite" },
      lastPlayed: { never: "that you've never played" },
    },
  },
  /** The count line while the list for the rules just saved is worked out; the old one stays. */
  updating: "Updating…",
  /** Under a newer Wave's rules, on the page and in the car. */
  updateWave: "Update Wave to play its songs.",
  /** The page of a newer Wave's rules: opens Version History, where updates are. */
  seeUpdates: "See Updates",
};
