/**
 * The app log's line for one YT Music search that Search asked (#1914): which search, the query,
 * the country it went out with, whether it went signed in, how many results came back and the
 * first few in YouTube's order. Two phones can get different answers for the same query (the
 * account's session and the phone's country travel with it); this line is what tells them apart.
 * It never names the account.
 */

import type { YtArtistAlbum, YtArtistCandidate } from "./ytArtist.ts";
import type { YtSong } from "./ytMusic.ts";
import type { YtCommunityPlaylist } from "./ytSearch.ts";

/** How many results a line lists; the count says how many came back. */
export const YT_SEARCH_LOG_SHOWN = 10;

/** Which of YT Music's searches answered. */
export type YtSearchLogKind = "songs" | "videos" | "artists" | "albums" | "communityPlaylists";

/** How a search went out: its query, the country YouTube was told, and the session it carried. */
export interface YtSearchLogContext {
  readonly query: string;
  /** The country (`gl`) as the phone's region gives it, or null when the phone names none. */
  readonly region: string | null;
  /** Whether the YouTube account's session went with it; null when that couldn't be read. */
  readonly signedIn: boolean | null;
}

/** One result as the line lists it. */
export interface YtSearchLogItem {
  /** Its video, browse or playlist id. */
  readonly id: string;
  readonly title: string;
  /** Its first artist or author, when it has one. */
  readonly by: string | null;
  /** What YouTube says it is, when that matters: a music video or an upload. */
  readonly note?: string | null;
}

// not UI text: the app log's names for the searches
const KIND_NAMES: Record<YtSearchLogKind, string> = {
  songs: "Songs",
  videos: "Videos",
  artists: "Artists",
  albums: "Albums",
  communityPlaylists: "Community playlists",
};

// not UI text: the app log's notes on a result
const VIDEO_NOTES: Record<string, string> = {
  MUSIC_VIDEO_TYPE_OMV: "music video",
  MUSIC_VIDEO_TYPE_UGC: "upload",
};

/** A song or video result: its video id, title, first artist and, for a video, what kind. */
export const ytSongLogItem = (
  song: Pick<YtSong, "videoId" | "title" | "artists" | "videoType">,
): YtSearchLogItem => ({
  id: song.videoId,
  title: song.title,
  by: song.artists[0] ?? null,
  note: VIDEO_NOTES[song.videoType ?? ""] ?? null,
});

/** An artist result: their page and name. */
export const ytArtistLogItem = (artist: YtArtistCandidate): YtSearchLogItem => ({
  id: artist.browseId,
  title: artist.name,
  by: null,
});

/** An album result: its page, title and first artist. */
export const ytAlbumLogItem = (album: YtArtistAlbum): YtSearchLogItem => ({
  id: album.browseId,
  title: album.title,
  by: album.artists[0] ?? null,
});

/** A community playlist result: its id, title and author. */
export const ytPlaylistLogItem = (playlist: YtCommunityPlaylist): YtSearchLogItem => ({
  id: playlist.playlistId,
  title: playlist.title,
  by: playlist.author,
});

// not UI text: the app log's note on the session
const sessionNote = (signedIn: boolean | null): string =>
  signedIn === null ? "session unknown" : signedIn ? "signed in" : "signed out";

// not UI text: the app log's note on a result
const itemNote = (item: YtSearchLogItem, place: number): string =>
  `${place}. ${item.id} "${item.title}"${item.by === null ? "" : ` by ${item.by}`}${
    item.note == null ? "" : ` (${item.note})`
  }`;

/**
 * The line for [kind]'s answer [items] to the search [context] describes, such as
 * `Songs search "skyfall" (region BR, signed in): 20 results; 1. KmEayhLcUAg "skyfall" by softsync; …`.
 */
export const ytSearchLogLine = (
  kind: YtSearchLogKind,
  context: YtSearchLogContext,
  items: readonly YtSearchLogItem[],
): string => {
  const shown = items.slice(0, YT_SEARCH_LOG_SHOWN).map((item, index) => itemNote(item, index + 1));
  // not UI text: the app log's count
  const count = items.length === 1 ? "1 result" : `${items.length} results`;
  // not UI text: the app log's line
  return `${KIND_NAMES[kind]} search "${context.query}" (region ${context.region ?? "none"}, ${sessionNote(context.signedIn)}): ${[count, ...shown].join("; ")}`;
};

/**
 * The region of a BCP 47 [locale] such as `pt-BR` or `en-Latn-US` (its two-letter or three-digit
 * subtag, upper-cased), or null when it names none, as YouTube's `gl` is read from the phone.
 */
export const localeRegion = (locale: string): string | null => {
  const subtags = locale.split(/[-_]/u).slice(1);
  const region = subtags.find((subtag) => /^(?:[a-z]{2}|\d{3})$/iu.test(subtag));
  return region === undefined ? null : region.toUpperCase();
};
