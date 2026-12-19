/** Made for you: the smart playlists Wave builds on the phone (phase 1, no editor). */
export const madeForYouEn = {
  /** The mark before a smart playlist's summary line. */
  mark: "✦",
  /** Each playlist's name, on its Home card and its page. */
  names: {
    globalTop: "Global top",
    justArrived: "Just arrived",
  },
  /** The one line under the name on its page: where the songs come from. */
  summary: {
    globalTop: "Every week · YouTube Music's chart",
    justArrived: "Added in the last 30 days",
  },
  /** Why the page is empty, in one sentence. */
  empty: {
    globalTop: "Nothing on the chart this week.",
    justArrived: "Nothing new in your Library in the last 30 days.",
  },
  /** The count line of a playlist from the network opened before its first answer. */
  loading: {
    globalTop: "Getting the chart…",
  },
  /** Under the count line offline, when some of the songs only stream. */
  offlineCount: (count: number): string =>
    `No connection: only the ${count} in your Library ${count === 1 ? "plays" : "play"}`,
  /** Beside a playlist that exists only with YT Music on (Global top), while it's off. */
  needsYtMusic: "Needs YouTube Music",
  /** A smart playlist that isn't here today, opened from an old link. */
  gone: {
    title: "This playlist isn't here today",
    message: "Smart playlists change with your listening. Find today's on Home.",
  },
};
