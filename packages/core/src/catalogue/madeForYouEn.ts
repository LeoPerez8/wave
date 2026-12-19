/** Made for you: the smart playlists Wave builds on the phone (phase 1, no editor). */
export const madeForYouEn = {
  /** What one is, said where a list names kinds. */
  kind: "Smart playlist",
  /** The mark before a smart playlist's line and count. */
  mark: "✦",
  names: {
    /** "Throwbacks · 1 year ago": one playlist per step back; the step never breaks across lines. */
    throwback: (unit: "month" | "year", count: number) =>
      `Throwbacks · ${count}\u00a0${unit}${count === 1 ? "" : "s"}\u00a0ago`,
    releasesForYou: "New releases for you",
    globalTop: "Global top",
    forgottenFavorites: "Forgotten favorites",
    justArrived: "Just arrived",
    neverPlayed: "Never played",
  },
  /** The line under the name on its page: where the songs come from and when the list changes. */
  summary: {
    throwback: (week: string) => `Played ${week} · changes every day`,
    releasesForYou: "From the artists you play most · updated daily",
    globalTop: "YouTube Music's global chart · updated weekly",
    forgottenFavorites: "Favorites unplayed for 6 months or more",
    justArrived: "Added in the last 30 days",
    neverPlayed: "50 you've never played · new pick every day",
  },
  /** Why the page is empty, in one sentence. */
  empty: {
    /** The week's first day (its month only when it differs) and last day. */
    throwback: (fromDay: number, fromMonth: string | null, toDay: number, toMonth: string) =>
      `You didn't play anything between ${fromDay}${fromMonth === null ? "" : ` ${fromMonth}`} and ${toDay} ${toMonth}.`,
    releasesForYou: "The artists you play most haven't released anything in the last 30 days.",
    globalTop: "Nothing on the chart this week.",
    forgottenFavorites: "You've played all your favorites in the last 6 months.",
    justArrived: "Nothing new in your Library in the last 30 days.",
    neverPlayed: "You've played every song in your Library.",
  },
  /** On the count line while the first lookup runs. */
  loading: {
    releasesForYou: "Looking for new releases…",
    globalTop: "Getting the chart…",
  },
  /** On the count line offline, when some songs only stream. */
  offlineCount: (count: number) => `No connection: only the ${count} in your Library play`,
  /** A smart playlist that no longer exists (a Throwbacks step that left), opened from an old link. */
  gone: {
    title: "This playlist isn't here today",
    message: "Smart playlists change with your listening. Find today's on Home.",
  },
  showInPlaylists: "Show in Playlists",
  card: {
    title: "Smart playlists",
    /** On the Playlists card's row: how many are switched on. */
    row: (count: number) => `${count} in Playlists`,
    lead: "Choose which show in Playlists and Android Auto.",
    needsYtMusic: "Needs YouTube Music",
  },
  /** A release's line over its songs: "Single · 12 Dec". */
  releaseLine: (type: "single" | "ep" | "album", date: string) =>
    `${type === "single" ? "Single" : type === "ep" ? "EP" : "Album"} · ${date}`,
  /** A smart playlist's ⋯ for screen readers. */
  actions: "Smart playlist actions",
};
