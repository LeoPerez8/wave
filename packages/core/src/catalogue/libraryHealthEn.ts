import { formatNumber } from "../formatting.ts";
import type { HealthProblem } from "../libraryHealth.ts";
import { plural } from "../plural.ts";

const count = (n: number): string => formatNumber("en", n);
const songs = (n: number): string =>
  `${count(n)} ${plural("en", n, { one: "song", other: "songs" })}`;

/**
 * Library health (Settings › Library): its row, page, lists and Leave as is. The Fix Songs run,
 * its notification and its toast keep Fix Songs' own text (`fixSongs`).
 */
export const libraryHealthEn = {
  title: "Library Health",
  /** Settings › Library's row, under the title. */
  summary: (percent: number, toSee: number) => `${percent}% in order · ${songs(toSee)} to check`,
  allInOrder: "All in order",
  waitingForScan: "Waiting for the scan",
  /** The page's line under its title. */
  header: (total: number, percent: number) => `${songs(total)} · ${percent}% in order`,
  /** The header with everything in order: just the total. */
  headerTotal: (total: number) => songs(total),
  fixedHere: (n: number) => `${songs(n)} fixed on this device`,
  /** Under fixedHere: how many of them Wave fixed on its own in the last seven days. */
  fixedAlone: (n: number) => `Wave fixed ${songs(n)} on its own this week`,
  headerCounting: (total: number | null) =>
    total === null ? "Counting…" : `${songs(total)} · Counting…`,
  offline: "Offline. Fix comes back when the phone is online.",
  /** Each count's row, and its list's title. */
  problems: {
    cover: "No Cover",
    genre: "Missing or Updated Genres",
    lyrics: "No Lyrics",
    place: "No Year or Track",
    duplicates: "Duplicates",
    videos: "Music Videos",
  },
  sections: { automatic: "Automatic fixes", manual: "Manual decisions" },
  clearCategories: (n: number) =>
    `${count(n)} ${plural("en", n, { one: "category", other: "categories" })} clear`,
  expandClear: "Show clear categories",
  collapseClear: "Hide clear categories",
  /** What a row says under its name: where the fix comes from, or how it went. */
  sources: {
    genres: "Last.fm, iTunes, Deezer",
    deezer: "Look up on Deezer",
    lrclib: "Look up on LRCLIB",
    bestCopy: "Keep the best copy",
    swap: "Swap for the original",
    swapping: "Swapping…",
    none: "None",
    /** Music Videos at zero (pt-BR's is masculine). */
    noneVideos: "None",
    notFound: "Not found",
    fixing: "Fixing…",
    queued: "Queued",
    stopped: (service: string) => `Stopped: ${service} didn't answer`,
  },
  /** The label on a problem's row while Wave repairs it, and how that ended. */
  repair: {
    fixing: (done: number, total: number, time: string | null) =>
      [`Fixing · ${count(done)} of ${count(total)}`, time].filter(Boolean).join(" · "),
    done: (n: number, time: string | null) =>
      [`${count(n)} done`, time].filter(Boolean).join(" · "),
    notFound: (done: number, total: number, left: number) =>
      `${count(done)} of ${count(total)} · ${count(left)} not found`,
    failed: (done: number, total: number, failed: number) =>
      `${count(done)} of ${count(total)} · ${count(failed)} failed`,
    stopped: (done: number, total: number) => `Stopped at ${count(done)} of ${count(total)}`,
    /** What a screen reader hears a tap on it does. */
    tryAgain: "Tries these songs again",
  },
  actions: {
    fix: "Fix",
    see: "See",
    retry: "Try Again",
  },
  /** The button at the bottom: one Fix Songs run on every online problem's songs. */
  fixAll: (n: number) => `Fix ${songs(n)}`,
  cancel: "Cancel",
  lookupsOff: "Turn on Fix Songs Online to look up missing details.",
  turnOn: "Turn On",
  allInOrderLine:
    "Every song has a cover, a genre, lyrics, a year and a track number, none has two files and none is a music video in the song's place.",
  /** The songs left as they are, at the end of the page and as a list. */
  left: "Left as Is",
  leftCount: (n: number) => songs(n),
  undo: "Undo",
  undoFor: (title: string) => `Undo Leave as Is for “${title}”`,
  /** A song's line in Left as Is: the problems it was left for first, then its artist. */
  leftLine: (problems: readonly HealthProblem[], artist: string) =>
    [...problems.map((problem) => libraryHealthEn.problems[problem]), artist].join(" · "),
  /** A problem's list: the line under its title. */
  listLine: {
    cover: (n: number, albums: number) =>
      `${songs(n)} on ${count(albums)} ${plural("en", albums, { one: "album", other: "albums" })}`,
    songs: (n: number) => songs(n),
    notFound: (n: number) => `${songs(n)} · nothing found`,
    duplicates: (n: number) =>
      `${count(n)} ${plural("en", n, { one: "song", other: "songs" })} with more than one file`,
  },
  fixCount: (n: number) => `Fix ${count(n)}`,
  /** An album in No Cover: its artist and how many of its songs have no cover. */
  albumLine: (artist: string, n: number) => `${artist} · ${songs(n)}`,
  /** The song menu's entries in a problem's list. */
  leaveAsIs: "Leave as Is",
  leaveAlbumAsIs: "Leave Album as Is",
  /** Duplicates. */
  mergeNote:
    "Choose which copy to keep. After you confirm, it takes the others' plays, favorite and playlists; the other files go to Android's trash.",
  keepCopies: (groups: number, chosen: boolean): string => {
    if (groups === 1) return "Keep the Selected Copy";
    return chosen ? "Keep Selections in All" : "Keep the Best in All";
  },
  stays: "Stays",
  goes: "Goes",
  selectCopyToKeep: (title: string, format: string) =>
    `Select the ${format} copy of ${title} to keep`,
  copyAlreadySelected: "This copy is selected to keep. Confirm below to resolve the duplicates.",
  copyWillBeKept: "Selects this copy to keep. No files are removed until you confirm below.",
  copyLabel: "Copy",
  compareCopies: "Swipe sideways to compare all copies.",
  formatLabel: "Format",
  qualityLabel: "Quality",
  sizeLabel: "Size",
  playsLabel: "Plays",
  favoriteLabel: "Favorite",
  playlistsLabel: "Playlists",
  favorite: "Yes",
  notFavorite: "No",
  noPlaylists: "None",
  unknown: "Unknown",
  /** A copy's first line: format, bitrate when known, size. */
  copyLine: (format: string, kbps: number | null, size: string) =>
    [format, kbps === null ? null : `${count(kbps)} kbps`, size].filter(Boolean).join(" · "),
  plays: (n: number) =>
    n === 0 ? "No plays" : `${count(n)} ${plural("en", n, { one: "play", other: "plays" })}`,
  inPlaylist: (name: string) => `in ${name}`,
  resolved: (n: number, size: string) =>
    `${count(n)} ${plural("en", n, { one: "duplicate", other: "duplicates" })} resolved · ${size} freed`,
  nothingDeleted: "No file was deleted",
  /** Leave as Is when the Wave account holds as many marks as it can. */
  marksFull: "Wave can't keep more songs left as they are.",
  /** The Playlists section, under the Library's rows, and its lists. */
  playlists: {
    title: "Playlists",
    line: (entries: number, playlists: number) =>
      `${songs(entries)} in ${count(playlists)} ${plural("en", playlists, { one: "playlist", other: "playlists" })}`,
    problems: {
      notFound: "Not Found",
      unavailable: "Unavailable",
      repeated: "Repeated",
      onlineOnly: "Only Play Online",
    },
    sources: {
      searchAgain: "Search again or remove",
      otherVersion: "Find another version",
      keepOne: "Keep one",
      download: (size: string) => `Download · about ${size}`,
      none: "None",
      ytMusicOff: "YT Music is off",
    },
    actions: {
      searchAgain: "Search",
      find: "Find",
      see: "See",
      download: "Download",
    },
    /** An entry's line: its artist, then its playlist. */
    entryLine: (artist: string, playlist: string) => `${artist} · ${playlist}`,
    remove: "Remove",
    removeFor: (title: string, playlist: string) => `Remove “${title}” from ${playlist}`,
    searchAllAgain: (n: number) => `Search ${count(n)} Again`,
    findAll: (n: number) => `Find ${count(n)}`,
    listLine: {
      notFound: (n: number) =>
        n === 0 ? "Every song found online" : `${songs(n)} not found online`,
      unavailable: (n: number) => `${n === 0 ? "No song" : songs(n)} whose video left YouTube`,
      repeated: (n: number) => `${n === 0 ? "No song" : songs(n)} in a playlist more than once`,
      onlineOnly: (n: number, playlists: number) =>
        n === 0
          ? "No song plays only online"
          : `${songs(n)} in ${count(playlists)} ${plural("en", playlists, { one: "playlist", other: "playlists" })}`,
    },
    repeatedLine: (times: number, playlist: string) => `${count(times)} times in ${playlist}`,
    keepOne: "Keep One",
    keepOneFor: (title: string, playlist: string) => `Keep one “${title}” in ${playlist}`,
    keepOneInAll: "Keep One in All",
    repeatsRemoved: (n: number) =>
      `${count(n)} ${plural("en", n, { one: "repeat", other: "repeats" })} removed`,
    playlistLine: (n: number, size: string) => `${songs(n)} · about ${size}`,
    downloadFor: (playlist: string) => `Download ${playlist}`,
    downloadAll: (size: string) => `Download All · about ${size}`,
  },
  /** Music Videos: Library files that are a music video, once the original was found. */
  videos: {
    listLine: (n: number) =>
      n === 0
        ? "No music video with its original found"
        : `${count(n)} ${plural("en", n, { one: "music video", other: "music videos" })} · original found`,
    note: "Wave downloads the original straight from YouTube Music, gives it the video's plays, favorite and playlists, and sends the video to the trash.",
    /** A video's second line: its artist, then the video's length and the original's. */
    line: (artist: string, video: string, original: string) =>
      `${artist} · video ${video} · original ${original}`,
    swap: "Swap",
    swapFor: (title: string) => `Swap “${title}” for the original`,
    swapAll: (n: number) => `Swap ${count(n)} for the Original`,
    progress: (done: number, total: number) => `Swapping… ${count(done)} of ${count(total)}`,
    downloading: "Downloading the original…",
    queued: "Queued",
    swapped: (n: number) =>
      `${count(n)} ${plural("en", n, { one: "music video", other: "music videos" })} swapped for the original`,
    nothingSwapped: "No music video was swapped",
  },
  /** Playlist entries swapped for the original on their own, at the end of the page. */
  swapped: {
    title: "Swapped for You",
    count: (n: number) => (n === 0 ? "No songs" : songs(n)),
    note: "Playlist entries that played a music video now play the song's original. Undo brings the video back, and it isn't swapped again.",
    /** A swap's line: the original's artists, then its playlist. */
    line: (artist: string, playlist: string) => `${artist} · ${playlist}`,
    undoFor: (title: string) => `Undo the swap of “${title}”`,
  },
  /** Genres Wave replaced on its own, at the end of the page. */
  genreUpdates: {
    title: "Updated Genres",
    note: "Wave found a genre that fits these songs better. Undo brings the old one back, and Wave doesn't replace it again.",
    /** What follows the old genre, struck through: the new one, then the artist. */
    becomes: (after: string) => ` → ${after}`,
    artist: (artist: string) => ` · ${artist}`,
    undoFor: (title: string) => `Undo the genre change of “${title}”`,
    couldntUndo: "Couldn't bring the old genre back",
  },
};
