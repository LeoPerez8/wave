import { appLog } from "@/log/appLog";

/** Why a tap Wave received did nothing. */
export type IgnoredTap =
  | "a page is still opening"
  | "already on that page"
  | "YouTube Music is off"
  | "offline"
  | "the song can't play"
  | "the row can't be selected"
  | "selecting"
  | "an earlier tap is still at work"
  | "the row has changed";

/** The app log's line for a tap ignored on purpose (#3496): [on] is a kind, never a name or an id. */
export const noteIgnoredTap = (why: IgnoredTap, on: string): void =>
  // not UI text: the app log's line
  appLog("info", "WaveTap", `Tap ignored on ${on}: ${why}`);

/** The route segments that say what a page is; the rest of a path can be an id or a name. */
const PAGES: ReadonlySet<string> = new Set([
  "album",
  "artist",
  "genre",
  "playlist",
  "yt-album",
  "yt-artist",
  "yt-playlist",
  "smart",
  "smart-taken-out",
  "discover",
  "discover-mix",
  "playlist-timeline",
  "playlist-invite",
  "recap",
  "recognized",
  "smart-rules",
  "stats",
  "settings",
  "dj",
]);

/** The kind of page [href] opens, for the app log: "a link to album", or "another page". */
export const pageKind = (href: string): string => {
  const kind = href
    .split("?", 1)[0]!
    .split("/")
    .findLast((segment) => PAGES.has(segment));
  return kind === undefined ? "a link to another page" : `a link to ${kind}`;
};
