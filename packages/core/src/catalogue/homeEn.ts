import type { HomeSectionId } from "../homeSections.ts";
import { plural } from "../plural.ts";

/** Home: its title's button, section titles, empty states and edit mode. */
export const homeEn = {
  /** Home's large title, after the two waves: Wave's name, the same in every language. */
  title: "Wave",
  /** Each section's title, in sentence case as Home heads it (the followed artists' sections and Community playlists have their own). */
  sections: {
    dj: "DJ",
    discover: "Discover",
    "in-your-orbit": "In your orbit",
    "from-your-library": "From your library",
    "recently-added": "Recently added",
    "recently-played": "Recently played",
    "most-played": "Most played",
    "most-played-albums": "Most played albums",
    "most-played-artists": "Most played artists",
    favorites: "Favorites",
    stats: "Stats",
  } satisfies Record<
    Exclude<
      HomeSectionId,
      "new-releases" | "upcoming-shows" | "community-playlists" | "magic-queue" | "artist-mixes"
    >,
    string
  >,
  /** Recently played's cards that name no song, album, artist or Library playlist. */
  recentlyPlayed: {
    /** A YouTube Music playlist whose title Wave never kept. */
    playlist: "Playlist",
    /** A mix's card, by the kind of mix it was. */
    mixes: {
      magic: "Magic Queue",
      dj: "DJ",
      discoverMix: "Mix",
      mix: "Mix",
      related: "Related",
      newReleases: "New releases",
    } as Record<string, string>,
    /** A mix's card for screen readers: a tap plays it again. */
    playAgain: (mix: string) => `Play ${mix} again`,
    /** A mix's card tapped, and its songs couldn't be read. */
    playAgainFailed: "Couldn't play the mix again",
  },
  settings: "Settings",
  seeAll: "See all",
  emptyTitle: "Nothing here yet",
  emptyMessage:
    "Home shows Magic Queue and news from artists you follow. Add music, and what you play joins them: recently played, most played and Favorites.",
  noSections: "Long-press Home to add sections back.",
  playHint: "Play something, and what you listen to will show up here.",
  edit: "Edit Home",
  djCard: {
    edit: "Edit",
    selection: (names: readonly string[], more: number) =>
      names.length === 0 && more > 0
        ? `${more} ${plural("en", more, { one: "selection", other: "selections" })}`
        : names.join(", ") + (more > 0 ? ` and ${more} more` : ""),
  },
  /** Home's menu (the title's ⋯ and long press) and its Discover sliders entry (#1696). */
  options: "Home options",
  adjustRecommendations: "Adjust recommendations",
  notOnHome: "Not on Home",
};
