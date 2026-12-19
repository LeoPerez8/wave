/** Made for you: the smart playlists Wave builds on the phone (phase 1, no editor). */
export const madeForYouEn = {
  /** What one is, under its name in its menu ("Smart playlist · 25 songs"). */
  kind: "Smart playlist",
  /** The mark before a smart playlist's summary line. */
  mark: "✦",
  /** Each playlist's name, on its Home card and its page. */
  names: {
    justArrived: "Just arrived",
  },
  /** The one line under the name on its page: where the songs come from. */
  summary: {
    justArrived: "Added in the last 30 days",
  },
  /** Why the page is empty, in one sentence. */
  empty: {
    justArrived: "Nothing new in your Library in the last 30 days.",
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
