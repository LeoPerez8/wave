import { formatNumber } from "../formatting.ts";
import { plural } from "../plural.ts";

const n = (count: number): string => formatNumber("en", count);
const p = (count: number, one: string, other: string): string =>
  plural("en", count, { one, other });

/** Remove Downloads' question on a playlist or album, and its message with nothing to remove (`removeDownloadsAlert`). */
export const removeDownloadsEn = {
  title: (count: number): string =>
    p(count, `Remove ${n(count)} download?`, `Remove ${n(count)} downloads?`),
  /** [size] is `formatStorageSize`'s. */
  frees: (size: string): string => `Frees ${size}.`,
  stayInPlaylist: (count: number): string =>
    p(
      count,
      "The song leaves your Library, but stays in the playlist and plays online.",
      "The songs leave your Library, but stay in the playlist and play online.",
    ),
  leaveLibrary: (count: number): string =>
    p(
      count,
      "The song leaves your Library and plays online.",
      "The songs leave your Library and play online.",
    ),
  /** The songs that stay ([count] in all), each group with why ([groups]: `kept`, `onlyHere`). */
  staying: (_count: number, groups: readonly string[]): string =>
    `Staying on your phone: ${groups.join(" and ")}.`,
  kept: {
    anotherPlaylist: (count: number): string =>
      `${n(count)} that ${p(count, "is", "are")} in another playlist or in Favorites`,
    aPlaylist: (count: number): string =>
      `${n(count)} that ${p(count, "is", "are")} in a playlist or in Favorites`,
  },
  onlyHere: (count: number): string =>
    `${n(count)} that ${p(count, "isn't", "aren't")} on YouTube Music`,
  /** Why the songs that go won't play for now, and until when. */
  wontPlay: {
    offline: (count: number): string =>
      `You're offline, so ${p(count, "it", "they")} won't play until you're back online.`,
    ytMusicOff: (count: number): string =>
      `YT Music is off, so ${p(count, "it", "they")} won't play until you turn it on in Settings.`,
    ytMusicOffAndOffline: (count: number): string =>
      `YT Music is off and you're offline, so ${p(count, "it", "they")} won't play until you turn it on in Settings and you're back online.`,
  },
  remove: "Remove",
  nothing: "Nothing to remove",
  noDownloads: "None of these songs has a file on your phone.",
};
