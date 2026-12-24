import { plural } from "../plural.ts";
import { formatNumber } from "../formatting.ts";
import type { DiscoverRowId, MixRowId } from "../homeSections.ts";
import type { MixSliderStep } from "../mixSliders.ts";
import type { DiscoverMixLevel } from "../discoverMixLevels.ts";
import type { DiscoverMixAction } from "../discoverMixActions.ts";

/** Discover on Home: its rows, mixes, the Magic Queue row and the level card. */
export const discoverEn = {
  /** The label over each row. */
  rows: {
    "magic-queue": "Magic Queue",
    "artist-mixes": "Artist mixes",
    "genre-mixes": "Genre mixes",
  } satisfies Record<DiscoverRowId, string>,
  /** A row's refresh button as TalkBack hears it, for new mixes. */
  refresh: {
    "artist-mixes": "Get new artist mixes",
    "genre-mixes": "Get new genre mixes",
  } satisfies Record<MixRowId, string>,
  /** A carousel page as TalkBack hears it: the row's name and the page's place. */
  pageOf: (name: string, page: number, pages: number) =>
    `${name}, page ${formatNumber("en", page)} of ${formatNumber("en", pages)}`,
  otherSongs: "Get other songs",
  updating: "Updating…",
  buildingMixes: "Building your mixes",
  findingSongs: "Finding songs",
  /** A mix's caption and the name a saved copy gets. */
  mixTitle: (name: string) => `${name} mix`,
  brazilianFunk: "Brazilian Funk",
  /** The Brazilian genre families besides Brazilian Funk, as mixes and Stats name them. */
  mpb: "MPB",
  sambaPagode: "Samba & Pagode",
  sertanejo: "Sertanejo",
  forroAxe: "Forró & Axé",
  /** Sleep noise (white noise, rain): a category outside the music families (#2811). */
  noise: "Noise",
  songs: (count: number) =>
    plural("en", count, {
      one: `${formatNumber("en", count)} song`,
      other: `${formatNumber("en", count)} songs`,
    }),
  /** A Magic Queue song card's TalkBack label. */
  startMagicQueue: (title: string, artist: string, album: string | null) =>
    `${title} by ${artist}${album ? `, ${album}` : ""}, start Magic Queue`,
  newMixes: "New mixes",
  /** A Discover row's visible refresh button; screen readers hear the row's own `refresh` label (#1696). */
  refreshShort: "Refresh",
  newSongs: "New songs",
  undo: "Undo",
  searchLimit: (minutes: number) =>
    `Search limit reached · new mixes in about ${formatNumber("en", minutes)} min`,
  openMixFailed: "Couldn't open the mix's actions",
  saveMixFailed: "Couldn't save the mix as a playlist",
  saved: (name: string) => `Saved ${name}`,
  actions: {
    playNext: "Play Next",
    addToQueue: "Add to Queue",
    saveAsPlaylist: "Save as Playlist",
    downloadAlbum: "Download Mix",
    cancelAlbumDownload: "Cancel Download",
    retryFailed: "Retry Failed",
  } satisfies Record<DiscoverMixAction, string>,
  goneTitle: "This mix is gone",
  goneMessage: "Home has today's mixes while YT Music is on.",
  settings: "Discover settings",
  settingsNeedsYtMusic: "Discover settings, needs YT Music",
  newMusic: "New music",
  genreFaithfulness: "Genre faithfulness",
  popularity: "Popularity",
  /** Under the Mood pills on Discover's card (#2088). */
  moodNote: "Mood shapes the Magic Queue. DJ keeps its own.",
  faithfulnessNote:
    "Same genres excludes known unrelated genres. Close, Balanced and Neighbours lower them less at each step. Wander ignores genre. Unknown genres always stay.",
  mobileFaithfulnessNote:
    "Same genres leaves known unrelated genres out of Artist mixes and Magic Queue. Close, Balanced and Neighbours rank them lower. Wander ignores genre. Genre mixes always stay within their genre.",
  /** The new-music levels, 1 to 5, and the share of new songs each gives. */
  levels: {
    0: "All familiar",
    1: "Mostly familiar",
    2: "More familiar",
    3: "Balanced",
    4: "Mostly new",
    5: "All new",
  } satisfies Record<DiscoverMixLevel, string>,
  newShare: (percent: number) => `${formatNumber("en", percent)}% new`,
  faithfulnessSteps: {
    1: "Same genres",
    2: "Close",
    3: "Balanced",
    4: "Neighbours",
    5: "Wander",
  } satisfies Record<MixSliderStep, string>,
  popularitySteps: {
    1: "Hits",
    2: "Popular",
    3: "Balanced",
    4: "Lesser known",
    5: "Deep cuts",
  } satisfies Record<MixSliderStep, string>,
};
