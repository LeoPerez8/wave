/**
 * Library Health's Playlists section (docs/spec.md, Library Health › Playlists): what the
 * playlists hold that doesn't play, plays twice or plays only online, counted from the
 * entries alone. Its counts are its own: the share in order stays the Library's.
 */

import { entryVideoType, isMusicVideo } from "./musicVideoSwap.ts";
import { readPlaylistEntrySong } from "./playlistEntries.ts";
import { joinArtists, type YtSong } from "./ytMusic.ts";

/** A count in the Playlists section, in its order. */
export type PlaylistProblem = "videos" | "notFound" | "unavailable" | "repeated" | "onlineOnly";

/** The section's rows, top to bottom: Only Play Online last, as it isn't a fault. */
export const PLAYLIST_PROBLEMS: readonly PlaylistProblem[] = [
  "videos",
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
  /** YouTube answered that the entry's video is gone. */
  readonly videoGone?: boolean;
  /**
   * A music video the automatic swap hasn't settled yet: the pass that ships with it, or the
   * 30-day search again, is still looking for its original.
   */
  readonly swapPending?: boolean;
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
    videos: [] as number[],
    notFound: [] as number[],
    unavailable: [] as number[],
    onlineOnly: [] as number[],
  };
  let onlineOnlyBytes = 0;
  const byKey = new Map<string, number[]>();
  const playlists = new Set<number>();
  for (const entry of entries) {
    playlists.add(entry.playlistId);
    if (entry.key !== null) {
      const key = `${entry.playlistId}\u001f${entry.key}`;
      const list = byKey.get(key);
      if (list === undefined) byKey.set(key, [entry.id]);
      else list.push(entry.id);
    }
    if (entry.kind === "notFound") ids.notFound.push(entry.id);
    else if (entry.kind === "stream" && entry.videoGone === true) ids.unavailable.push(entry.id);
    else if (entry.kind === "stream" && entry.swapPending === true) ids.videos.push(entry.id);
    else if (entry.kind === "stream" || entry.kind === "unsearched") {
      ids.onlineOnly.push(entry.id);
      onlineOnlyBytes += downloadBytesEstimate(entry.durationMs);
    }
  }
  const playlistOf = new Map(entries.map((entry) => [entry.id, entry.playlistId]));
  const repeated: RepeatedGroup[] = [];
  for (const list of byKey.values())
    if (list.length > 1)
      repeated.push({ playlistId: playlistOf.get(list[0] ?? -1) ?? 0, ids: list });
  return { entries: entries.length, playlists: playlists.size, ids, repeated, onlineOnlyBytes };
};

/** How many a row shows: entries, or for Repeated the songs held more than once. */
export const playlistHealthCount = (health: PlaylistHealth, problem: PlaylistProblem): number =>
  problem === "repeated" ? health.repeated.length : health.ids[problem].length;

/** The entries Keep One takes out: every repeat but the first of its group. */
export const repeatsToRemove = (groups: readonly RepeatedGroup[]): number[] =>
  groups.flatMap((group) => group.ids.slice(1));

/** What a Playlists row says under its name. */
export type PlaylistSource =
  "swapping" | "searchAgain" | "otherVersion" | "keepOne" | "download" | "none" | "ytMusicOff";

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
    case "videos":
      return { source: "swapping", action: null, disabled: false, neutral };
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
 * [row] as the section counts it; null when its stored song can't be read. [gone] says whether
 * YouTube answered its video is gone, [pending] whether the automatic swap is still on it.
 */
export const playlistHealthEntry = (
  row: PlaylistEntryRow,
  { gone = false, pending = false }: { readonly gone?: boolean; readonly pending?: boolean } = {},
): PlaylistHealthItem | null => {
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
  const musicVideo = isMusicVideo(entryVideoType(stored.song));
  return {
    ...base,
    kind: "stream",
    key: `yt:${stored.song.videoId}`,
    song: stored.song,
    musicVideo,
    videoGone: gone,
    swapPending: pending && musicVideo,
  };
};
