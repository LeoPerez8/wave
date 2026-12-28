import { formatNumber } from "../formatting.ts";

/** A day of a Throwbacks week as its lines write it; null leaves the month or year out. */
export interface ThrowbackDay {
  readonly day: number;
  /** 1 to 12. */
  readonly month: number | null;
  readonly year: number | null;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Dec 16", or "Dec 29, 2025" with a year. */
const throwbackDay = (day: number, month: number, year: number | null = null): string =>
  `${MONTHS[month - 1]} ${day}${year === null ? "" : `, ${year}`}`;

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
    releasesForYou: "New releases for you",
    globalTop: "Global top",
    forgottenFavorites: "Forgotten favorites",
    justArrived: "Just arrived",
    neverPlayed: "Never played",
  },
  /** Short summaries for cards and the fixed playlists' pages. */
  summary: {
    releasesForYou: "Every day · from your top 20 artists",
    globalTop: "Every week · YouTube Music's chart",
    forgottenFavorites: "Not played for 6 months or more",
    justArrived: "Added in the last 30 days",
    neverPlayed: "Every day · 50 never played",
  },
  /** On the page, explain the original rules in the space beside the mosaic. */
  reason: {
    "forgotten-favorites": "Favorites you haven't played in at least 6 months.",
    "just-arrived": "Songs you added to your Library in the last 30 days.",
    "never-played": "Each day, Wave picks up to 50 songs you hadn't played before today.",
  },
  favoriteCriterion: "★ Favorites",
  /** The cutoff day counts, for Last played and Date added alike. */
  cutoff: (field: string, period: string) => `${field} ${period} ago or earlier`,
  /** Why the page is empty, in one sentence. */
  empty: {
    releasesForYou: "The artists you play most haven't released anything in the last 30 days.",
    globalTop: "Nothing on the chart this week.",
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
     * The summary under its name: its week ("Week of Dec 16–22, 2025"). The
     * first day's month and year only when the last day's differ; a year only
     * when it isn't this one.
     */
    week: ({
      first,
      last,
    }: {
      readonly first: ThrowbackDay;
      readonly last: ThrowbackDay & { readonly month: number };
    }) =>
      first.month === null
        ? `Week of ${throwbackDay(first.day, last.month)}–${last.day}${last.year === null ? "" : `, ${last.year}`}`
        : `Week of ${throwbackDay(first.day, first.month, first.year)}–${throwbackDay(last.day, last.month, last.year)}`,
    /** Its empty page: "You didn't play anything between Nov 14 and Nov 20." */
    empty: (
      first: { readonly day: number; readonly month: number | null },
      last: { readonly day: number; readonly month: number },
    ) =>
      `You didn't play anything between ${throwbackDay(first.day, first.month ?? last.month)} and ${throwbackDay(last.day, last.month)}.`,
  },
  /** On the count line of one that reads the network, opened before its first answer. */
  loading: {
    releasesForYou: "Looking for new releases…",
    globalTop: "Getting the chart…",
  },
  /** Under the count line offline, when some of its songs only stream. */
  offlineCount: (count: number) =>
    count === 0
      ? "None of these songs can play without a connection"
      : `No connection: only the ${count} in your Library ${count === 1 ? "plays" : "play"}`,
  /** The count line's end while some of its Library songs are missing (#2822): greyed, a tap downloads. */
  notHere: (count: number) => `${formatNumber("en", count)} missing`,
  /** A release's line before its songs: "Single · Dec 12". */
  releaseLine: (type: "single" | "ep" | "album", day: number, month: string) =>
    `${type === "single" ? "Single" : type === "ep" ? "EP" : "Album"} · ${month} ${day}`,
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
  /**
   * Songs taken out of Forgotten favorites, Just arrived or Never played (#2821): out of that
   * playlist only, kept in a list of their own until restored.
   */
  takenOut: {
    /** The toast after a song leaves, with Undo: "Removed from Forgotten favorites". */
    toast: (name: string) => `Removed from ${name}`,
    /** The toast when the playlist's list can't hold another song: it stays in. */
    full: (name: string) => `Can't remove more songs from ${name}. Restore some first.`,
    /** The playlist menu's row, with its count, and the title of its list. */
    title: "Removed from This Playlist",
    /** Under each song of the list: "Removed on Dec 3". */
    removedOn: (date: string) => `Removed on ${date}`,
    /** A song's menu in the list: back in the playlist. */
    restore: "Restore",
    /** The list's menu: every song back in the playlist, after a question. */
    empty: "Empty List",
    emptyQuestion: "Empty the list?",
    emptyMessage: (name: string) => `All these songs can come back to ${name}.`,
    /** The list's ⋯, for screen readers. */
    actions: "List actions",
  },
};
