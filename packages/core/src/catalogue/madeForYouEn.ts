/** A day of a Throwbacks week as its lines write it; null leaves the month or year out. */
export interface ThrowbackDay {
  readonly day: number;
  /** 1 to 12. */
  readonly month: number | null;
  readonly year: number | null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "16", "16 Dec" or "29 Dec 2025". */
const throwbackDay = ({ day, month, year }: ThrowbackDay): string =>
  `${day}${month === null ? "" : ` ${MONTHS[month - 1]}`}${year === null ? "" : ` ${year}`}`;

/** Made for you: the smart playlists Wave builds on the phone (phase 1, no editor). */
export const madeForYouEn = {
  /** What one is, under its name in its menu ("Smart playlist · 25 songs"). */
  kind: "Smart playlist",
  /** The mark before a smart playlist's summary line. */
  mark: "✦",
  /** Each playlist's name, on its Home card and its page. */
  names: {
    /**
     * A Throwbacks step's name everywhere but its Home card ("Throwbacks · 1
     * year ago"): the step never breaks across lines.
     */
    throwback: (unit: "month" | "year", count: number) =>
      `Throwbacks · ${count}\u00a0${unit}${count === 1 ? "" : "s"}\u00a0ago`,
    forgottenFavorites: "Forgotten favorites",
    justArrived: "Just arrived",
    neverPlayed: "Never played",
  },
  /** The one line under the name on its page: where the songs come from. */
  summary: {
    forgottenFavorites: "Not played for 6 months or more",
    justArrived: "Added in the last 30 days",
    neverPlayed: "Every day · 50 you've never played",
  },
  /** Why the page is empty, in one sentence. */
  empty: {
    forgottenFavorites: "You've played all your favorites in the last 6 months.",
    justArrived: "Nothing new in your Library in the last 30 days.",
    neverPlayed: "You've played every song in your Library.",
  },
  /** Throwbacks: what the owner played most in the same week some months or years ago. */
  throwback: {
    /** Its Home card's second line, under the step. */
    name: "Throwbacks",
    /** Its Home card's title: the step ("1 year ago"), kept together. */
    step: (unit: "month" | "year", count: number) =>
      `${count}\u00a0${unit}${count === 1 ? "" : "s"}\u00a0ago`,
    /**
     * The summary under its name: its week ("Week of 16–22 Dec 2025"). The
     * first day's month and year only when the last day's differ; a year only
     * when it isn't this one.
     */
    week: ({ first, last }: { readonly first: ThrowbackDay; readonly last: ThrowbackDay }) =>
      `Week of ${throwbackDay(first)}–${throwbackDay(last)}`,
    /** Its empty page: "You didn't play anything between 14 and 20 Nov." */
    empty: (
      first: { readonly day: number; readonly month: number | null },
      last: { readonly day: number; readonly month: number },
    ) =>
      `You didn't play anything between ${throwbackDay({ ...first, year: null })} and ${throwbackDay({ ...last, year: null })}.`,
  },
  /** A smart playlist that isn't here today, opened from an old link. */
  gone: {
    title: "This playlist isn't here today",
    message: "Smart playlists change with your listening. Find today's on Home.",
  },
  /** The menu's plain action, as the playlist shows in Playlists or not. */
  showInPlaylists: "Show in Playlists",
  removeFromPlaylists: "Remove from Playlists",
  /** A smart playlist's ⋯, for screen readers. */
  actions: "Smart playlist actions",
  /** Playlists' card of switches, opened from the last row of Playlists' title card. */
  card: {
    title: "Smart playlists",
    /** On that row's right: how many show in Playlists. */
    row: (count: number) => `${count} in Playlists`,
    lead: "Choose which show in Playlists and Android Auto.",
    /** Under a switch that can't be used while YouTube Music is off. */
    needsYtMusic: "Needs YouTube Music",
  },
};
