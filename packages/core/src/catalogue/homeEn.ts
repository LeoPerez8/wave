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
    "other-orbits": "Other orbits",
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
      orbit: "Magic Queue",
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
  seeAll: "See all",
  emptyTitle: "Nothing here yet",
  emptyMessage:
    "Home shows Magic Queue and news from artists you follow. Add music, and what you play joins them: recently played, most played and Favorites.",
  noSections: "Long-press Home to add sections back.",
  playHint: "Play something, and what you listen to will show up here.",
  edit: "Edit Home",
  djCard: {
    selection: (names: readonly string[], more: number) =>
      names.length === 0 && more > 0
        ? `${more} ${plural("en", more, { one: "selection", other: "selections" })}`
        : names.join(", ") + (more > 0 ? ` and ${more} more` : ""),
  },
  /** Discover's sliders, from a tap on Home's title (#1696). */
  adjustRecommendations: "Adjust recommendations",
  notOnHome: "Not on Home",
  /** Other orbits (#1965): other accounts' orbits, one carousel per person chosen. */
  otherOrbits: {
    edit: "Edit",
    /** A carousel's head, as a screen reader says it: a tap plays all 9 songs. */
    play: (name: string) => `Play ${name}'s orbit as a Magic Queue`,
    /** A song card's label: a tap starts a Magic Queue from it, guided by [name]'s taste. */
    startFrom: (title: string, artist: string, name: string) =>
      `${title}, ${artist}. Starts a Magic Queue guided by ${name}'s taste`,
    invitationTitle: "Listen through someone's taste",
    invitation:
      "Choose people with a public profile. Their orbit shows here, and a tap plays a Magic Queue their taste guides.",
    choosePeople: "Choose People",
    /** The editor: the people shown, then the public profiles not chosen. */
    place: { from: "from Other orbits", to: "to Other orbits" },
    notChosen: "Public profiles",
    unavailable: "Unavailable",
    /** A chosen person the service no longer serves: their name went with their public profile. */
    notServed: "No longer public",
    editNote:
      "Only public profiles with an orbit are listed. Someone unavailable comes back on their own.",
    /** A head's line under the name (#2134): the song the person is playing now. */
    listening: (title: string, artist: string) => `Listening · ${title} — ${artist}`,
    /** The same line once the song's length has passed, for up to 1 hour after its start. */
    listened: (minutes: number, title: string, artist: string) =>
      `Listened ${minutes} min ago · ${title} — ${artist}`,
    /** The listening line as a screen reader says it: a tap starts a Magic Queue from the song. */
    listeningLabel: (name: string, title: string, artist: string) =>
      `${name} is listening to ${title} by ${artist}. Starts a Magic Queue guided by ${name}'s taste`,
    /** The listened line as a screen reader says it. */
    listenedLabel: (name: string, minutes: number, title: string, artist: string) =>
      `${name} listened to ${title} by ${artist} ${minutes} ${minutes === 1 ? "minute" : "minutes"} ago. Starts a Magic Queue guided by ${name}'s taste`,
  },
};
