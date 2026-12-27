import type { HomeSectionId } from "../homeSections.ts";
import type { ListeningLine } from "../listeningNow.ts";
import { plural } from "../plural.ts";

interface OrbitLine {
  readonly kind: ListeningLine["kind"];
  readonly song: Pick<ListeningLine["song"], "title" | "credit">;
}

/** Home: its title's button, section titles, empty states and edit mode. */
export const homeEn = {
  /** Home's large title, after the two waves: Wave's name, the same in every language. */
  title: "Wave",
  saveToLibrary: "Save to Library",
  savePlaylistFailed: "Couldn't save the playlist",
  /** Each section's title, in sentence case as Home heads it (the followed artists' sections and Community playlists have their own). */
  orbits: "Orbits",
  playlists: "Playlists",
  followedArtistsMix: "Followed artists mix",
  newReleasesMix: "New releases mix",
  mixesAndPlaylists: "Mixes and playlists",
  artistMixes: "Made for you",
  yourPlaylists: "Your playlists",
  newSection: "New",
  sections: {
    dj: "DJ",
    discover: "Discover",
    "in-your-orbit": "In your orbit",
    "made-for-you": "Made for you",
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
  opensStats: "Opens Stats",
  seeAll: "See all",
  emptyTitle: "Nothing here yet",
  emptyMessage:
    "Explore Magic Queue and news from artists you follow. Add music to see your favorites and most played songs here.",
  noSections: "Long-press Home to add sections back.",
  playHint: "Play something, and what you listen to will show up here.",
  edit: "Edit Home",
  djCard: {
    selection: (names: readonly string[], more: number) =>
      names.length === 0 && more > 0
        ? `${more} ${plural("en", more, { one: "selection", other: "selections" })}`
        : names.join(", ") + (more > 0 ? ` and ${more} more` : ""),
    /** The card's line left in Jam (spec #2118): the first people picked, the owner as "you", and how many follow. */
    jam: (names: readonly string[], more: number) =>
      names.length === 0
        ? `Jam with ${more} ${plural("en", more, { one: "person", other: "people" })}`
        : `Jam with ${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
  },
  /** Discover's sliders, from a tap on Home's title (#1696). */
  adjustRecommendations: "Adjust recommendations",
  previewShorter: "Preview shorter Home",
  applyPreview: "Apply",
  cancelPreview: "Cancel",
  undoPreview: "Undo",
  abovePlayer: "Above the mini player",
  partialSection: "Partly visible",
  notOnHome: "Not on Home",
  /** Other orbits (#1965): other accounts' orbits, one carousel per person chosen. */
  otherOrbits: {
    mine: "You",
    liveName: (name: string) => `${name}, listening now`,
    all: (count: number) => `All (${count})`,
    search: "Search people",
    empty: "No people found.",

    edit: "Edit",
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
    /** The current or last shared song under the selected name. */
    line: (line: OrbitLine) =>
      line.kind === "listening"
        ? `Listening now · ${line.song.title} — ${line.song.credit}`
        : `Last played · ${line.song.title} — ${line.song.credit}`,
    /** A null name means the listener's own orbit. */
    lineLabel: (name: string | null, line: OrbitLine) =>
      line.kind === "listening"
        ? `${name === null ? "You are" : name + " is"} listening to ${line.song.title} by ${line.song.credit}. Plays the song`
        : `${name ?? "You"} last listened to ${line.song.title} by ${line.song.credit}. Plays the song`,
  },
};
