/** DJ: the screen where the owner picks the artists a Magic Queue starts from. */
export const djEn = {
  title: "DJ",
  /** The line under the title on Discover's DJ card. */
  cardDetail: "A queue made from the artists you pick",
  /** The action at the bottom of Discover's DJ card. */
  cardAction: "Pick artists",
  /** The pill that starts the queue: "Play", then "Play · 3" with 3 tiles selected. */
  play: "Play",
  playCount: (count: number) => `Play · ${count}`,
  close: "Close",
  clear: "Clear",
  /** Play's name for screen readers while the first batch is read. */
  starting: "Starting your queue",
  /** An artist tile's name for screen readers: its kind, then the artist. */
  artistTile: (name: string) => `Artist, ${name}`,
  /** An album tile's name for screen readers: its kind, then the album and its artist. */
  albumTile: (title: string, artist: string) => `Album, ${title}, ${artist}`,
  /** A genre family tile's name for screen readers. */
  genreTile: (name: string) => `Genre, ${name}`,
  /** The placeholder tiles' name for screen readers while the chart's artists are on their way. */
  loadingArtists: "Loading artists",
  nothingToPick: "Nothing to pick from yet. Play some music and come back.",
  noSongsFound: "No songs found for what you picked.",
  /** The title of the Adjust sheet, which the bottom bar's summary of it opens. */
  adjust: "Adjust",
  /** The search's back arrow, which returns to the grid. */
  backToGrid: "Back to DJ",
  artistVariety: "Artist variety",
  /** Artist variety's steps: how far the queue strays from the selected artists. */
  varietySteps: {
    low: "Same artists",
    close: "Close",
    medium: "Balanced",
    wide: "Wide",
    high: "Wander",
  },
  /** Each Artist variety step as the bottom bar's summary of Adjust names it. */
  defaultSettings: "Default",
  varietyNotes: "The slider limits how far recommendations stray from the selected artists.",
  mood: "Mood",
  /** What joins the moods that are on in the bottom bar's summary: "Energetic + Relaxing". */
  moodsJoiner: " + ",
  moodNames: { energetic: "Energetic", relaxing: "Relaxing", upbeat: "Upbeat" },
  /** Adjust's filter: New releases leans the queue to recent records. */
  /** The grid's search button, and what a screen reader calls its field. */
  search: "Search artists",
  /** What the empty search field says. */
  searchPlaceholder: "Artists",
  /** The search's line when nothing matches what's typed. */
  searchNoMatches: "No artists match.",
  /** Why no result can be added: the selection holds its most ([max]) tiles. */
  searchFull: (max: number) =>
    `You've picked ${max}, the most a queue can start from. Unselect one to add another.`,
  /** The catalog line over the grid's selection row, with how many tiles are selected. */
  selection: (count: number) => `Your selection · ${count}`,
  /** The selection row's line while nothing is selected. */
  selectionEmpty: "Tap artists to start",
  /** A mark of the selection row for screen readers: a tap takes [name] out of the selection. */
  removeFromSelection: (name: string) => `Remove ${name}`,
  /** Under an artist tile whose artist the Library doesn't have. */
  newToYou: "New to you",
  /** The bottom bar's summary of Adjust and its icon for screen readers: they open Adjust. */
  adjustSummary: (summary: string) => `Adjust, ${summary}`,
  /** What Up Next says over a queue started from DJ. */
  magicQueueFromDj: "Magic Queue · from DJ",
  /** DJ Jam (spec #2118): the switch under the title, and its name for screen readers. */
  modes: "DJ or Jam",
  modeDj: "DJ",
  modeJam: "Jam",
  /** The owner's own tile in Jam's grid. */
  you: "You",
  /** A person tile's name for screen readers. */
  personTile: (name: string) => `Person, ${name}`,
  /** The line in Your selection while fewer than 2 people are picked. */
  jamPickPeople: "Pick 2 to 6 people",
  /** Jam's grid with no public profile but the owner's. */
  jamNobody:
    "No one has shared their orbit yet. People show up here when their Wave profile is public.",
  /** Under the grid: what a Jam does. */
  jamDetail: "Mixes the orbits of the people you pick. Everyone gets a turn in every batch.",
};
