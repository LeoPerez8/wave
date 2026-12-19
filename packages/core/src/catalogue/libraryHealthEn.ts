import { formatNumber } from "../formatting.ts";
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
  headerCounting: (total: number | null) =>
    total === null ? "Counting…" : `${songs(total)} · Counting…`,
  offline: "Offline. Fix comes back when the phone is online.",
  /** Each count's row, and its list's title. */
  problems: {
    cover: "No Cover",
    genre: "No Genre",
    lyrics: "No Lyrics",
    place: "No Year or Track",
    duplicates: "Duplicates",
    videos: "Music Videos",
  },
  /** What a row says under its name: where the fix comes from, or how it went. */
  sources: {
    deezer: "Look up on Deezer",
    lrclib: "Look up on LRCLIB",
    bestCopy: "Keep the best copy",
    swap: "Swap for the original",
    swapping: "Swapping…",
    none: "None",
    noneVideos: "None",
    notFound: "Not found",
    fixing: "Fixing…",
    queued: "Queued",
    stopped: (service: string) => `Stopped: ${service} didn't answer`,
  },
  actions: {
    fix: "Fix",
    see: "See",
    retry: "Try Again",
  },
  /** The button at the bottom: one Fix Songs run on every online problem's songs. */
  fixAll: (n: number) => `Fix ${songs(n)}`,
  fixAllNote: "Covers, genres, years and track numbers from Deezer, lyrics from LRCLIB.",
  cancel: "Cancel",
  lookupsOff: "Fix needs Fix Songs Online, which is off in Lyrics and Tags.",
  turnOn: "Turn On",
  allInOrderLine:
    "Every song has a cover, a genre, lyrics, a year and a track number, none has two files and none is a music video in the song's place.",
  /** The songs left as they are, at the end of the page and as a list. */
  left: "Left as Is",
  leftCount: (n: number) => songs(n),
  undo: "Undo",
  undoFor: (title: string) => `Undo Leave as Is for “${title}”`,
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
    "The copy that stays takes the others' plays, favorite and playlists. The rest go to the trash.",
  keepBestInAll: "Keep the Best in All",
  keepChosen: "Keep These Copies",
  stays: "Stays",
  goes: "Goes",
  /** A copy's first line: format, bitrate when known, size. */
  copyLine: (format: string, kbps: number | null, size: string) =>
    [format, kbps === null ? null : `${count(kbps)} kbps`, size].filter(Boolean).join(" · "),
  plays: (n: number) =>
    n === 0 ? "No plays" : `${count(n)} ${plural("en", n, { one: "play", other: "plays" })}`,
  favorite: "favorite",
  inPlaylist: (name: string) => `in ${name}`,
  /** A Goes label's screen-reader hint. */
  keepThisInstead: "Keeps this copy instead",
  resolved: (n: number, size: string) =>
    `${count(n)} ${plural("en", n, { one: "duplicate", other: "duplicates" })} resolved · ${size} freed`,
  nothingDeleted: "No file was deleted",
  /** Music Videos: Library files that are a music video, once the original was found. */
  videos: {
    listLine: (n: number) =>
      `${count(n)} ${plural("en", n, { one: "music video", other: "music videos" })} · original found`,
    note: "Wave downloads the original (Soulseek with Download in best quality on, otherwise YouTube Music), gives it the video's plays, favorite and playlists, and sends the video to the trash.",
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
    nothingDeleted: "No video was deleted. The originals stay in the Library.",
  },
  /** The Playlists section, under the Library's rows: its own counts, not in the share. */
  playlists: {
    title: "Playlists",
    line: (entries: number, playlists: number) =>
      `${songs(entries)} in ${count(playlists)} ${plural("en", playlists, { one: "playlist", other: "playlists" })}`,
    problems: {
      videos: "Music Videos",
      notFound: "Not Found",
      unavailable: "Unavailable",
      repeated: "Repeated in a Playlist",
      onlineOnly: "Only Play Online",
    },
    sources: {
      swapping: "Swapping for the original…",
      searchAgain: "Search again or remove",
      otherVersion: "Find another version",
      keepOne: "Keep one",
      download: (size: string) => `Download · about ${size}`,
      none: "None",
      noneVideos: "None",
      ytMusicOff: "YT Music is off",
    },
    actions: {
      searchAgain: "Search",
      find: "Find",
      see: "See",
      download: "Download",
    },
    entryLine: (artist: string, playlist: string) => `${artist} · ${playlist}`,
    remove: "Remove",
    removeFor: (title: string, playlist: string) => `Remove “${title}” from ${playlist}`,
    searchAllAgain: (n: number) => `Search ${count(n)} Again`,
    findAll: (n: number) => `Find ${count(n)}`,
    listLine: {
      notFound: (n: number) => `${songs(n)} not found online`,
      unavailable: (n: number) => `${songs(n)} whose video left YouTube`,
      repeated: (n: number) =>
        `${count(n)} ${plural("en", n, { one: "song", other: "songs" })} in a playlist more than once`,
      onlineOnly: (n: number, playlists: number) =>
        `${songs(n)} in ${count(playlists)} ${plural("en", playlists, { one: "playlist", other: "playlists" })}`,
    },
    repeatedLine: (times: number, playlist: string) => `${count(times)} times in ${playlist}`,
    keepOne: "Keep One",
    keepOneInAll: "Keep One in All",
    repeatsRemoved: (n: number) =>
      `${count(n)} ${plural("en", n, { one: "repeat", other: "repeats" })} removed`,
    playlistLine: (n: number, size: string) => `${songs(n)} · about ${size}`,
    downloadAll: (size: string) => `Download All · about ${size}`,
  },
  /** Playlist entries swapped for the original on their own, at the end of the page. */
  swapped: {
    title: "Swapped Automatically",
    count: (n: number) => songs(n),
    note: "Playlist entries that played a music video now play the song's original. Undo brings the video back, and it isn't swapped again.",
    undoFor: (title: string) => `Undo the swap of “${title}”`,
  },
};
