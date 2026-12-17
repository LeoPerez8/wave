import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";

const count = (n: number): string => formatNumber("en", n);
const songs = (n: number): string =>
  `${count(n)} ${plural("en", n, { one: "song", other: "songs" })}`;

/** Library health (Settings › Library): its row, page, lists and Leave as is. */
export const libraryHealthEn = {
  title: "Library Health",
  progress: "Fixing songs · 342 of 784",
  result: "712 fixed · 72 not found · 0 failed",
  trash: (n: number) =>
    n === 1
      ? "Allow Wave to move 1 file to the trash?"
      : `Allow Wave to move ${n} files to the trash?`,
  merge: "Plays, favorites and playlists go to the copies you keep.",
  allow: "Allow",
  deny: "Deny",
  keep: "Keep selected copies",
  menu: "More options",
  /** Settings › Library's row, under the title. */
  summary: (percent: number, toSee: number) => `${percent}% in order · ${songs(toSee)} to check`,
  allInOrder: "All in order",
  waitingForScan: "Waiting for the scan",
  /** The page's line under its title. */
  header: (total: number, percent: number) => `${songs(total)} · ${percent}% in order`,
  headerCounting: (total: number) => `${songs(total)} · Counting…`,
  headerAllInOrder: (total: number) => `${songs(total)} · all in order`,
  offline: "Offline. Fix comes back when the phone is online.",
  problems: {
    cover: "No Cover",
    genre: "No Genre",
    lyrics: "No Lyrics",
    place: "No Year or Track Number",
    duplicates: "Duplicates",
  },
  sources: {
    deezer: "Look up on Deezer",
    lrclib: "Look up on LRCLIB",
    bestCopy: "Keep the best copy",
    none: "None",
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
    "Every song has a cover, a genre, lyrics, a year and a track number, and none has two files.",
  left: "Left as Is",
  leftCount: (n: number) => songs(n),
  undo: "Undo",
  /** A problem's list. */
  listLine: {
    cover: (n: number, albums: number) =>
      `${songs(n)} on ${count(albums)} ${plural("en", albums, { one: "album", other: "albums" })}`,
    songs: (n: number) => songs(n),
    notFound: (n: number) => `${songs(n)} · nothing found`,
    duplicates: (n: number) =>
      `${count(n)} ${plural("en", n, { one: "song", other: "songs" })} with more than one file`,
  },
  fixCount: (n: number) => `Fix ${count(n)}`,
  albumSongs: (n: number) => songs(n),
  /** The song menu's entries in a problem's list. */
  leaveAsIs: "Leave as Is",
  leaveAlbumAsIs: "Leave Album as Is",
  leaveAlbumDetail: (n: number) => songs(n),
  /** Duplicates. */
  keepBestInAll: "Keep the Best in All",
  stays: "Stays",
  goes: "Goes",
  plays: (n: number) => (n === 0 ? "no plays" : `${count(n)}×`),
  favorite: "favorite",
  inPlaylist: (name: string) => `in ${name}`,
  resolved: (n: number, size: string) =>
    `${count(n)} ${plural("en", n, { one: "duplicate", other: "duplicates" })} resolved · ${size} freed`,
  nothingDeleted: "No file was deleted",
};
