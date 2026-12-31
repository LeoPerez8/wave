/**
 * Wave's motion: the named durations and the shared springs (apps/mobile/DESIGN.md, Foundation
 * contracts › Motion). Android's reduce motion always wins: what animates with these jumps to
 * its end (or only fades) when Remove animations is on, as each call site already decides.
 */
import type { SpringShape } from "./bounce.ts";

/** Named durations, in ms. */
export const MOTION_MS = {
  /** Now Playing's play or pause star showing over the cover as it's tapped. */
  coverStar: 90,
  /** Now Playing's artist portraits expanding and collapsing. */
  artistStack: 320,
  /** The mini player's song leaving the way a skip swipe pushed it. */
  skipOut: 120,
  /** The player glyph changing between Play and Pause. */
  playerControl: 170,
  /** The Now Playing artwork trading across a directional curved boundary. */
  artworkSwap: 390,
  /** A press's sink and dim, a card or toast coming in, the A–Z spine's bubble. */
  tap: 140,
  /**
   * A row leaving its list (a swipe action that removes it, a reorder stepping aside), a toast
   * swiped off the top, and a held skip's label showing.
   */
  rowRemoval: 160,
  /** The artist page's tab underline sliding to the tab chosen, and its tab bar fading in pinned. */
  tabSwitch: 180,
  /** A segmented control's selected pill moving to the chosen segment. */
  segmentSwitch: 220,
  /** Search changing between recents, loading, and results in place. */
  searchCrossfade: 150,
  /** How long Now Playing's popped star stays before it fades. */
  starHold: 700,
  /** The burst around a newly filled favorite star. */
  starSparks: 480,
  /** How long the lyrics size pill stays once a pinch's fingers leave, before it fades as the star does. */
  lyricsSizeHold: 1000,
  /**
   * DJ's similar artists leaving from behind the one tapped (#3315), names and all. The grid makes
   * room for them in its first three quarters.
   */
  similarOut: 720,
  /** The popped star's fade. */
  starFade: 220,
  /** A synced lyric line easing to and from the sung tint. */
  lyricHighlight: 240,
  /** The mini player's next song sliding in after a skip swipe, and a held skip's label fading. */
  skipIn: 240,
  /** A tile's or cover's picture crossfading to the next. */
  tileCrossfade: 300,
  /** A Recap slide's line rising into place. */
  recapLineRise: 520,
  /** The wait before a Recap slide's next line rises after the one above it. */
  recapLineStagger: 120,
  /** The launch splash fading out over the first screen. */
  splashExit: 400,
  /** The launch splash's logo going down to become the mini player, instead of that fade. */
  openingWave: 620,
  /** Now Playing's artwork ground crossfading on a track change. */
  artworkCrossfade: 700,
  /** Now Playing's cover, title and artist flying to Lyrics' header and back. */
  coverToLyrics: 560,
  /** The same three flying to Share Song's card and back. */
  coverToShare: 640,
  /** Stats' podium bar growing into the top of its genre's page, and back. */
  barToGenre: 760,
  /** Home's seven days spreading into Stats' curve, and back. */
  weekToCurve: 820,
  /** A day of Habits' calendar opening into Listening History, and back. */
  dayToHistory: 620,
  /** An hour of Habits' map growing into the card of its songs, and back. */
  hourToCard: 860,
  /** A decade's bar in Taste splitting into its page's covers, and back. */
  barToCovers: 900,
  /** The Recap hour and weekday flipping on their station board until they stop. */
  stationBoard: 3000,
  /** A Recap's card growing into its first poster, and back. */
  cardToPoster: 700,
  /** Now Playing's cover, song, artist and album flying to the album's page. */
  playerToAlbum: 720,
  /** The Search button's glyph flying into the field and drawing its underline, and back. */
  searchGlyph: 520,
  /** Recognize's bars spreading along Search's field and going down to its card, and back. */
  recognizeGrowth: 900,
  /** The rest of an artist's name turning to ink in Search's field once taken. */
  nameCompleted: 260,
  /** A tapped Search filter sliding to the front of the pills, and its section rising. */
  filterToFront: 420,
  /** How much later each pill makes room for it than the one before. */
  filterStagger: 20,
  /** A genre family's bar splitting into its genres' bars, and closing again. */
  familySplit: 760,
  /** A tapped portrait growing into the artist page's photo, and back. */
  portraitToPage: 620,
  /** A tapped row's name growing into its page's title, and back. */
  rowToPage: 560,
  /** A tapped playlist's covers parting, growing and joining as its page's cover, and back. */
  mosaicToPage: 680,
  /** A song list's rows in sight walking to a new order, and its index changing with them. */
  rowsWalk: 640,
  /** An accepted invite's bar folding into your picture, which then rises to the members line. */
  inviteFold: 340,
  inviteRise: 560,
  /** An accepted party request going down to its place in the queue. */
  requestAccepted: 760,
  /** The next song rising from the first row of Up Next to the Queue's header. */
  nextSong: 720,
  /** A removed song's cover going to wait in the toast, and back to its row. */
  coverToToast: 640,
  /** A held lyric line becoming the title of its note, and back to its place. */
  verseToNote: 620,
  /** The trail round a held skip button running to the mark a jump lit. */
  skipComet: 240,
  /** Storage's ring unrolling into its sheet's bar, and rolling up again. */
  ringToBar: 640,
  /** A music folder's branch filling as it joins the Library, or giving way to its dashes. */
  branchFill: 420,
  /** The shake of a Library Health label whose repair failed. */
  repairShake: 360,
  /** A replaced genre struck through and the new one written beside it, and back on Undo. */
  genreRewrite: 760,
  /** A Look's card growing into the whole app, and the app going back into it. */
  lookOpening: 680,
} as const;

/**
 * The shared springs. None of them follows Bounce amount: sheets settling are navigation and
 * a pop or a cover stepping back is tap feedback (docs/spec.md, Bounce amount › Not affected).
 * What a Bounce amount scales is a spring that puts something dragged back
 * (`RETURN_SPRINGS`, through `bounceSpring`).
 */
export const SPRINGS = {
  /**
   * A sheet or page coming to rest where it was sent (Now Playing, its Queue page and the
   * library pickers): a little under critical damping, so it lands without a wobble.
   */
  settle: { damping: 30, stiffness: 300, mass: 1 },
  /** Something small popping in, like Now Playing's star: quick, with a lively overshoot. */
  pop: { damping: 14, stiffness: 260, mass: 0.6 },
  /** Now Playing's artwork stepping back while paused and forward on play: soft and slower. */
  step: { damping: 18, stiffness: 180, mass: 1 },
} as const satisfies Record<string, SpringShape>;

/** Changes of a number closer together than this are one count under way, in ms. */
const COUNT_RUN_MS = 1000;
const NUMBERS = /\d[\d.,\s]*/g;

/**
 * Whether [after] only moves a count on from [before] while it is still counting (a scan's files, a
 * download's percent): it lands plain, where a first or a lone change would fade.
 */
export const countsOn = (before: unknown, after: unknown, sinceLastMs: number): boolean =>
  sinceLastMs < COUNT_RUN_MS &&
  typeof before === "string" &&
  typeof after === "string" &&
  before !== after &&
  before.replace(NUMBERS, "0") === after.replace(NUMBERS, "0");
