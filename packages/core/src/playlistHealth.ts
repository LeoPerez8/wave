/**
 * Library Health's Playlists section (docs/spec.md, Library Health › Playlists): what the
 * playlists hold that doesn't play, plays twice or plays only online, counted from the
 * entries alone. Its counts are its own: the share in order stays the Library's.
 */

import { entryVideoType, isMusicVideo } from "./musicVideoSwap.ts";
import {
  readPlaylistEntrySong,
  writePlaylistEntrySong,
  type UnsearchedSong,
} from "./playlistEntries.ts";
import { spotifyYtMatch, type YtSongSearch } from "./spotifyImport.ts";
import type { YtDownloadJournalJob } from "./ytDownloads.ts";
import { joinArtists, type YtSong } from "./ytMusic.ts";

/** A count in the Playlists section, in its order. */
export type PlaylistProblem = "notFound" | "unavailable" | "repeated" | "onlineOnly";

/** The section's rows, top to bottom: Only Play Online last, as it isn't a fault. */
export const PLAYLIST_PROBLEMS: readonly PlaylistProblem[] = [
  "notFound",
  "unavailable",
  "repeated",
  "onlineOnly",
];

/** A playlist entry as the section sees it. */
export interface PlaylistHealthEntry {
  readonly id: number;
  readonly playlistId: number;
  /**
   * A Library track, a YT Music song streamed, a song an import listed and nobody searched yet,
   * or one an import couldn't find (`notFound`; a Spotify local file is `localFile`).
   */
  readonly kind: "library" | "stream" | "unsearched" | "notFound" | "localFile";
  /** What makes two entries the same song: the track id or the video id (Add to Playlist's key). */
  readonly key: string | null;
  readonly durationMs: number | null;
  /** YouTube answered that the entry's video is gone (`markedVideoGone`). */
  readonly videoGone?: boolean;
}

/** One song a playlist holds more than once: its entries, the first one first. */
export interface RepeatedGroup {
  readonly playlistId: number;
  readonly ids: readonly number[];
}

/** The section's counts. */
export interface PlaylistHealth {
  readonly entries: number;
  readonly playlists: number;
  readonly ids: { readonly [P in Exclude<PlaylistProblem, "repeated">]: readonly number[] };
  readonly repeated: readonly RepeatedGroup[];
  /** About how much Download would take for every entry that plays only online. */
  readonly onlineOnlyBytes: number;
}

/**
 * About how many bytes a download of [durationMs] takes, at the rate of YouTube Music's audio
 * (128 kbps): what Download says before it starts. Unknown lengths count as 3½ minutes.
 */
export const downloadBytesEstimate = (durationMs: number | null): number =>
  Math.round(((durationMs ?? 210_000) / 1000) * 16_000);

/** Counts [entries]: one entry falls in one row at most. */
export const playlistHealth = (entries: readonly PlaylistHealthEntry[]): PlaylistHealth => {
  const ids = {
    notFound: [] as number[],
    unavailable: [] as number[],
    onlineOnly: [] as number[],
  };
  let onlineOnlyBytes = 0;
  const byKey = new Map<string, { playlistId: number; ids: number[] }>();
  const playlists = new Set<number>();
  for (const entry of entries) {
    playlists.add(entry.playlistId);
    if (entry.key !== null) {
      const key = `${entry.playlistId}\u001f${entry.key}`;
      const group = byKey.get(key);
      if (group === undefined) byKey.set(key, { playlistId: entry.playlistId, ids: [entry.id] });
      else group.ids.push(entry.id);
    }
    if (entry.kind === "notFound") ids.notFound.push(entry.id);
    else if (entry.kind === "stream" && entry.videoGone === true) ids.unavailable.push(entry.id);
    else if (entry.kind === "stream" || entry.kind === "unsearched") {
      ids.onlineOnly.push(entry.id);
      onlineOnlyBytes += downloadBytesEstimate(entry.durationMs);
    }
  }
  const repeated: RepeatedGroup[] = [];
  for (const group of byKey.values()) if (group.ids.length > 1) repeated.push(group);
  return { entries: entries.length, playlists: playlists.size, ids, repeated, onlineOnlyBytes };
};

/**
 * [parts], each one playlist's count (`playlistHealth` of its entries), as the count of them all:
 * what counting every entry again gives, so an edit counts only the playlists it changed.
 */
export const joinPlaylistHealth = (parts: readonly PlaylistHealth[]): PlaylistHealth => {
  let entries = 0;
  let playlists = 0;
  let onlineOnlyBytes = 0;
  for (const part of parts) {
    entries += part.entries;
    playlists += part.playlists;
    onlineOnlyBytes += part.onlineOnlyBytes;
  }
  return {
    entries,
    playlists,
    ids: {
      notFound: parts.flatMap((part) => part.ids.notFound),
      unavailable: parts.flatMap((part) => part.ids.unavailable),
      onlineOnly: parts.flatMap((part) => part.ids.onlineOnly),
    },
    repeated: parts.flatMap((part) => part.repeated),
    onlineOnlyBytes,
  };
};

/** How many a row shows: entries, or for Repeated the songs held more than once. */
export const playlistHealthCount = (health: PlaylistHealth, problem: PlaylistProblem): number =>
  problem === "repeated" ? health.repeated.length : health.ids[problem].length;

/** The entries Keep One takes out: every repeat but the first of its group. */
export const repeatsToRemove = (groups: readonly RepeatedGroup[]): number[] =>
  groups.flatMap((group) => group.ids.slice(1));

/** What Keep One takes out of each playlist: every repeat but the first, by playlist. */
export const repeatsToRemoveByPlaylist = (
  groups: readonly RepeatedGroup[],
): { readonly playlistId: number; readonly ids: readonly number[] }[] => {
  const byPlaylist = new Map<number, number[]>();
  for (const group of groups) {
    const ids = group.ids.slice(1);
    if (ids.length === 0) continue;
    const list = byPlaylist.get(group.playlistId);
    if (list === undefined) byPlaylist.set(group.playlistId, ids);
    else list.push(...ids);
  }
  return [...byPlaylist].map(([playlistId, ids]) => ({ playlistId, ids }));
};

/** One playlist's entries that play only online, as Only Play Online lists them. */
export interface OnlineOnlyPlaylist {
  readonly playlistId: number;
  readonly ids: readonly number[];
  /** About how much its Download takes (`downloadBytesEstimate`). */
  readonly bytes: number;
}

/**
 * Only Play Online's rows: one per playlist holding any of [ids] among [entries], in the order
 * the playlists first come, with how many and about how much its Download takes.
 */
export const onlineOnlyPlaylists = (
  entries: readonly PlaylistHealthEntry[],
  ids: readonly number[],
): OnlineOnlyPlaylist[] => {
  const wanted = new Set(ids);
  const byPlaylist = new Map<number, { ids: number[]; bytes: number }>();
  for (const entry of entries) {
    if (!wanted.has(entry.id)) continue;
    const row = byPlaylist.get(entry.playlistId) ?? { ids: [], bytes: 0 };
    row.ids.push(entry.id);
    row.bytes += downloadBytesEstimate(entry.durationMs);
    byPlaylist.set(entry.playlistId, row);
  }
  return [...byPlaylist].map(([playlistId, row]) => ({ playlistId, ...row }));
};

/** What a Playlists row says under its name. */
export type PlaylistSource =
  "searchAgain" | "otherVersion" | "keepOne" | "download" | "none" | "ytMusicOff";

/** A Playlists row's button. */
export type PlaylistAction = "searchAgain" | "find" | "see" | "download";

/** A Playlists row: its line, its button (null: none), and whether the count is a fault. */
export interface PlaylistRow {
  readonly source: PlaylistSource;
  readonly action: PlaylistAction | null;
  readonly disabled: boolean;
  /** Only Play Online isn't a fault: its count is in the secondary tone, never the accent. */
  readonly neutral: boolean;
}

/** What [problem]'s row with [count] says and offers, online or not, with YT Music on or off. */
export const playlistHealthRow = (
  problem: PlaylistProblem,
  count: number,
  context: { readonly online: boolean; readonly ytMusicOn: boolean },
): PlaylistRow => {
  const neutral = problem === "onlineOnly";
  if (count === 0) return { source: "none", action: null, disabled: false, neutral };
  const network = !context.online;
  switch (problem) {
    case "repeated":
      return { source: "keepOne", action: "see", disabled: false, neutral };
    case "notFound":
    case "unavailable":
      if (!context.ytMusicOn)
        return { source: "ytMusicOff", action: "see", disabled: false, neutral };
      return problem === "notFound"
        ? { source: "searchAgain", action: "searchAgain", disabled: network, neutral }
        : { source: "otherVersion", action: "find", disabled: network, neutral };
    case "onlineOnly":
      return { source: "download", action: "download", disabled: network, neutral };
  }
};

/** A playlist entry as the index holds it: a Library track's, or its stored song. */
export interface PlaylistEntryRow {
  readonly id: number;
  readonly playlistId: number;
  readonly trackId: number | null;
  readonly ytSong: string | null;
  /** The Library track's title, artist and length, for a Library entry. */
  readonly title: string | null;
  readonly artist: string | null;
  readonly durationMs: number | null;
}

/** An entry as the section counts it, with what its row shows. */
export interface PlaylistHealthItem extends PlaylistHealthEntry {
  readonly title: string;
  readonly artist: string;
  /** The YT Music song it streams; null for any other entry. */
  readonly song: YtSong | null;
  readonly musicVideo: boolean;
}

/**
 * The key of a stored YT Music song's mark that YouTube said its video is gone: the time it
 * said so. It sits beside the song, so a version of Wave that doesn't know it reads the song as
 * it was, and any rewrite of the entry's song (Find, a swap, a search's answer) drops it.
 */
const VIDEO_GONE = "videoGone";

/** Whether the stored song [stored] carries the mark that its video is gone. */
export const markedVideoGone = (stored: string | null): boolean => {
  if (stored === null || !stored.includes(`"${VIDEO_GONE}"`)) return false;
  try {
    const value = JSON.parse(stored) as Record<string, unknown>;
    return typeof value[VIDEO_GONE] === "number";
  } catch {
    return false;
  }
};

/**
 * The stored song [stored] marked with its video gone at [at]: only a YT Music song is, and one
 * marked already stays as it is (null: nothing to write).
 */
export const markVideoGone = (stored: string, at: number): string | null => {
  const entry = readPlaylistEntrySong(stored);
  if (entry?.source !== "stream" || markedVideoGone(stored)) return null;
  return JSON.stringify({ ...(JSON.parse(stored) as object), [VIDEO_GONE]: at });
};

/** The stored song [stored] without the gone mark (null: it has none). */
export const unmarkVideoGone = (stored: string): string | null => {
  if (!markedVideoGone(stored)) return null;
  const { [VIDEO_GONE]: _gone, ...rest } = JSON.parse(stored) as Record<string, unknown>;
  return JSON.stringify(rest);
};

/**
 * [row] as the section counts it; null when its stored song can't be read. A YT Music song
 * marked gone (`markVideoGone`) is Unavailable.
 */
export const playlistHealthEntry = (row: PlaylistEntryRow): PlaylistHealthItem | null => {
  if (row.trackId !== null)
    return {
      id: row.id,
      playlistId: row.playlistId,
      kind: "library",
      key: `track:${row.trackId}`,
      durationMs: row.durationMs,
      title: row.title ?? "",
      artist: row.artist ?? "",
      song: null,
      musicVideo: false,
    };
  const stored = row.ytSong === null ? null : readPlaylistEntrySong(row.ytSong);
  if (stored === null) return null;
  const base = {
    id: row.id,
    playlistId: row.playlistId,
    durationMs: stored.song.durationMs,
    title: stored.song.title,
    artist: joinArtists(stored.song.artists),
  };
  if (stored.source === "unsearched")
    return { ...base, kind: "unsearched", key: null, song: null, musicVideo: false };
  if (stored.source === "unavailable")
    return { ...base, kind: stored.song.reason, key: null, song: null, musicVideo: false };
  return {
    ...base,
    kind: "stream",
    key: `yt:${stored.song.videoId}`,
    song: stored.song,
    musicVideo: isMusicVideo(entryVideoType(stored.song)),
    videoGone: markedVideoGone(row.ytSong),
  };
};

/**
 * Search Again on an entry an import couldn't find ([stored]): the song as its source listed it,
 * unsearched again, so the background fill searches it and settles it as it settles any
 * (`settleUnsearched`). Null for any other stored song: a Spotify local file isn't searched.
 */
export const searchAgainSong = (stored: string): string | null => {
  const entry = readPlaylistEntrySong(stored);
  if (entry?.source !== "unavailable" || entry.song.reason !== "notFound") return null;
  const { title, artists, album, durationMs, artworkUrl }: UnsearchedSong = entry.song;
  return writePlaylistEntrySong({
    source: "unsearched",
    song: { title, artists, album, durationMs, artworkUrl },
  });
};

/** What Find settles for an entry whose video is gone. */
export type OtherVersion<S extends YtSong> =
  | { readonly kind: "found"; readonly song: S }
  | { readonly kind: "notFound" }
  | { readonly kind: "failed" };

/**
 * Find on [gone], an entry's song whose video left YouTube: the first result of [answer] (a
 * recording search for it, `searchRecordingInTurn`) that is the same recording by the rules
 * imports and downloads use (`spotifyYtMatch`: the same title, artists and edition notes, the
 * lengths within 3 s, or the official music video fallback), and isn't the video that's gone.
 */
export const otherVersionOf = <S extends YtSong>(
  gone: YtSong,
  answer: YtSongSearch<S>,
): OtherVersion<S> => {
  if (!answer.ok) return { kind: "failed" };
  const match = spotifyYtMatch(
    gone,
    answer.songs.filter((song) => song.videoId !== gone.videoId),
  );
  return match === null ? { kind: "notFound" } : { kind: "found", song: match };
};

/**
 * The video a failed download says is gone: one that failed as `ytUnavailable` on YouTube's own
 * clear answer (removed, private, age-restricted; the native exception is its cause). A song
 * YouTube kept refusing ("YouTube refused the song…") or whose audio wasn't the song isn't one.
 * Null for any other job.
 */
export const downloadVideoGone = (job: YtDownloadJournalJob & { readonly video?: string }) => {
  if (job.phase !== "failed" || job.reason !== "ytUnavailable") return null;
  if (job.source !== undefined && job.source !== "youtube") return null;
  if (job.cause === undefined || !/YtException/.test(job.cause)) return null;
  if (job.cause.startsWith("YouTube refused")) return null;
  return job.video ?? job.song.videoId;
};
