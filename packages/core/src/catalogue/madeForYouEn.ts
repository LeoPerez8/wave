/** Made for you: the smart playlists Wave builds on the phone (phase 1, no editor). */
export const madeForYouEn = {
  /** What one is, under its name in its menu ("Smart playlist · 25 songs"). */
  kind: "Smart playlist",
  /** The mark before a smart playlist's summary line. */
  mark: "✦",
  /** Each playlist's name, on its Home card and its page. */
  names: {
    releasesForYou: "New releases for you",
    globalTop: "Global top",
    forgottenFavorites: "Forgotten favorites",
    justArrived: "Just arrived",
    neverPlayed: "Never played",
  },
  /** The one line under the name on its page: where the songs come from. */
  summary: {
    releasesForYou: "Every day · from your top 20 artists",
    globalTop: "Every week · YouTube Music's chart",
    forgottenFavorites: "Not played for 6 months or more",
    justArrived: "Added in the last 30 days",
    neverPlayed: "Every day · 50 you've never played",
  },
  /** Why the page is empty, in one sentence. */
  empty: {
    releasesForYou: "The artists you play most haven't released anything in the last 30 days.",
    globalTop: "Nothing on the chart this week.",
    forgottenFavorites: "You've played all your favorites in the last 6 months.",
    justArrived: "Nothing new in your Library in the last 30 days.",
    neverPlayed: "You've played every song in your Library.",
  },
  /** On the count line of one that reads the network, opened before its first answer. */
  loading: {
    releasesForYou: "Looking for new releases…",
    globalTop: "Getting the chart…",
  },
  /** Under the count line offline, when some of its songs only stream. */
  offlineCount: (count: number) =>
    `No connection: only the ${count} in your Library ${count === 1 ? "plays" : "play"}`,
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
};
