/**
 * Music videos in place of songs (docs/spec.md, Library › Music videos without an album, and
 * Library Health › Swapped for You): what kind of video a Library file or a playlist entry is,
 * when its original is searched again, and the swap of a playlist entry for its original, with
 * its undo.
 */

import { boundCollaborativeSong } from "./collaborativeRows.ts";
import {
  readPlaylistEntrySong,
  readPlaylistYtSong,
  readPlaylistYtSongValue,
  writePlaylistYtSong,
} from "./playlistEntries.ts";
import { musicVideoAudioTrack } from "./spotifyImport.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";
import { recordingMatchTitle, songSearchQuery, type YtSong } from "./ytMusic.ts";
import { videoTitle } from "./ytSearch.ts";

/**
 * A video's kind as the index records it: a song's audio track (YouTube Music's ATV), an
 * official music video (OMV), a user upload (UGC, a lyric video), or a music video that arrived
 * before Wave recorded the kind, inferred from how it came in.
 */
export type VideoType = "song" | "omv" | "ugc" | "video";

/** The kind YouTube Music's `musicVideoType` names; null when it names none Wave keeps. */
export const recordedVideoType = (musicVideoType: string | null | undefined): VideoType | null => {
  switch (musicVideoType) {
    case "MUSIC_VIDEO_TYPE_ATV":
      return "song";
    case "MUSIC_VIDEO_TYPE_OMV":
      return "omv";
    case "MUSIC_VIDEO_TYPE_UGC":
      return "ugc";
    default:
      return null;
  }
};

/**
 * YouTube Music's `musicVideoType` for the kind [type], as an entry's stored song keeps it (the
 * inverse of `recordedVideoType`). A music video of unknown kind (`video`, inferred) stores as an
 * official one: both swap for the original alike.
 */
export const ytMusicVideoType = (type: VideoType): string =>
  type === "song"
    ? "MUSIC_VIDEO_TYPE_ATV"
    : type === "ugc"
      ? "MUSIC_VIDEO_TYPE_UGC"
      : "MUSIC_VIDEO_TYPE_OMV";

/**
 * The kind of the video [videoId] a download saved, for song [song]: what YouTube said of the
 * video it served ([served], its `musicVideoType`), else the song's own listed kind when the
 * video is the song's own. Null without a video (an MP3 download) or when nothing says.
 */
export const downloadedVideoType = (
  videoId: string | null,
  song: Pick<YtSong, "videoId" | "videoType">,
  served: string | null | undefined,
): VideoType | null =>
  videoId === null
    ? null
    : (recordedVideoType(served) ??
      (videoId === song.videoId ? recordedVideoType(song.videoType) : null));

/**
 * A Library file's kind when none was recorded: a file with a video id that came without an
 * album (the index files it under "Unknown Album" and no Deezer match gave it one) is a video.
 */
export const inferredTrackVideoType = (track: {
  readonly videoType: VideoType | null;
  readonly albumless: "song" | "video" | null;
}): VideoType | null => track.videoType ?? (track.albumless === "video" ? "video" : null);

/**
 * A playlist entry's kind: what its stored song says, or, for an entry stored before the kind
 * was kept, an official music video when the official music video fallback matched it.
 */
export const entryVideoType = (
  song: Pick<YtSong, "videoType">,
  fromVideoFallback = false,
): VideoType | null => recordedVideoType(song.videoType) ?? (fromVideoFallback ? "omv" : null);

/** Whether [type] is a music video, official or not, rather than a song's own audio. */
export const isMusicVideo = (type: VideoType | null): boolean =>
  type === "omv" || type === "ugc" || type === "video";

// ---------------------------------------------------------------------------
// Searching for a music video's original

/** How long a video whose original wasn't found waits before it is searched again. */
export const ORIGINAL_SEARCH_AGAIN_MS = 30 * 24 * 60 * 60 * 1000;

/** The last search for a video's original: when, and the original it found (null: none). */
export interface OriginalSearch {
  readonly at: number;
  readonly found: YtAlbumSong | null;
}

/**
 * Whether a video's original is due a search at [now]: never searched, or not found 30 days
 * ago or more. A found original is never searched again.
 */
export const originalSearchDue = (last: OriginalSearch | null | undefined, now: number): boolean =>
  last == null || (last.found === null && now - last.at >= ORIGINAL_SEARCH_AGAIN_MS);

/** A music video whose original Wave looks for: a playlist entry's song or a Library file's. */
export type MusicVideo = Pick<YtSong, "videoId" | "title" | "artists" | "durationMs"> & {
  readonly album?: string | null;
};

/** The YouTube Music Songs query for [video]'s original: its title without its video notes, then its artists. */
export const originalSearchQuery = (video: MusicVideo): string =>
  songSearchQuery({ ...video, title: recordingMatchTitle(videoTitle(video.title)) });

/**
 * [video]'s original among the Songs [results]: the audio track of the same recording by
 * `musicVideoAudioTrack`'s rules (the video note set aside, the same edition notes, the video
 * up to 3 s shorter or 60 s longer), never another video nor the video itself; null when none is.
 */
export const originalAmong = <S extends YtAlbumSong>(
  video: MusicVideo,
  results: readonly S[],
): S | null =>
  musicVideoAudioTrack(
    video,
    results.filter((result) => result.videoId !== video.videoId),
  );

/**
 * The videos of [videos] due a search for their original at [now] (`originalSearchDue`, by
 * [searches] keyed by video id), each once, in the order given.
 */
export const originalSearchesDue = <V extends MusicVideo>(
  videos: readonly V[],
  searches: ReadonlyMap<string, OriginalSearch>,
  now: number,
): V[] => {
  const seen = new Set<string>();
  return videos.filter((video) => {
    if (seen.has(video.videoId)) return false;
    seen.add(video.videoId);
    return originalSearchDue(searches.get(video.videoId), now);
  });
};

// ---------------------------------------------------------------------------
// Playlist entries swapped on their own

/**
 * What the entry's stored song says of a swap, kept in the stored song itself so it syncs with
 * the entry: swapped (it holds the original; the video it held and when), undone (it holds the
 * video again and is never swapped again), or neither.
 */
export type EntrySwapMark =
  | { readonly kind: "swapped"; readonly video: YtAlbumSong; readonly at: number }
  | { readonly kind: "undone" }
  | null;

/** [stored] parsed, when it's a JSON object; null otherwise. */
const storedObject = (stored: string): Record<string, unknown> | null => {
  try {
    const value: unknown = JSON.parse(stored);
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};

/**
 * The stored song (as `yt_song` keeps it) of an entry that held [video] and now holds its
 * [original], swapped at [at]: the original as `writePlaylistYtSong` writes it, with the video
 * kept for Undo and Swapped for You.
 */
export const writeSwappedEntrySong = (
  original: YtAlbumSong,
  video: YtAlbumSong,
  at: number,
): string =>
  JSON.stringify({
    ...(JSON.parse(writePlaylistYtSong(original)) as object),
    swappedFrom: JSON.parse(writePlaylistYtSong(video)) as unknown,
    swappedAt: at,
  });

/** The stored song of an entry whose swap was undone: the video again, marked so it isn't swapped again. */
export const writeUndoneEntrySong = (video: YtAlbumSong): string =>
  JSON.stringify({ ...(JSON.parse(writePlaylistYtSong(video)) as object), keepsVideo: true });

/**
 * What the stored song [stored] says of a swap (`EntrySwapMark`). The kept video is read within
 * a collaborative playlist's bounds (`boundCollaborativeSong`), as another member may have
 * written it, so Swapped for You and Undo only ever show and write a bounded song.
 */
export const readEntrySwapMark = (stored: string): EntrySwapMark => {
  const value = storedObject(stored);
  if (value === null) return null;
  if (value["keepsVideo"] === true) return { kind: "undone" };
  const video = readPlaylistYtSongValue(value["swappedFrom"]);
  const at = value["swappedAt"];
  return video === null || typeof at !== "number"
    ? null
    : { kind: "swapped", video: boundCollaborativeSong(video), at };
};

/**
 * Whether an entry holding [video] swaps for [original] now: it holds a music video (official,
 * a user upload, or one the official music video fallback matched), an original was found, and
 * nobody undid a swap of it ([undone], the mark on the entry), so Undo holds on every phone.
 */
export const swapsOnItsOwn = (
  video: Pick<YtSong, "videoType" | "videoId">,
  original: YtSong | null,
  undone: boolean,
  fromVideoFallback = false,
): boolean =>
  original !== null &&
  original.videoId !== video.videoId &&
  isMusicVideo(entryVideoType(video, fromVideoFallback)) &&
  !undone;

/** A live playlist entry holding a YT Music song, as the swap reads it. */
export interface SwappableEntry {
  readonly itemId: number;
  /** Its stored song (`yt_song`), as read. */
  readonly ytSong: string;
}

/** An entry's swap to write: its stored song as read ([from]) and what it becomes. */
export interface EntrySwapWrite {
  readonly itemId: number;
  readonly from: string;
  readonly ytSong: string;
  /** The original it now holds. */
  readonly original: YtAlbumSong;
}

/**
 * The swaps due among [entries] at [now]: each entry holding a music video whose original
 * [searches] found (by video id), and whose swap nobody undid, becomes the original. Two phones
 * swapping the same entry write the same original.
 */
export const entrySwapsDue = (
  entries: readonly SwappableEntry[],
  searches: ReadonlyMap<string, OriginalSearch>,
  now: number,
): EntrySwapWrite[] =>
  entries.flatMap((entry): EntrySwapWrite[] => {
    const stored = readPlaylistEntrySong(entry.ytSong);
    if (stored?.source !== "stream") return [];
    const video = stored.song;
    const original = searches.get(video.videoId)?.found ?? null;
    const undone = readEntrySwapMark(entry.ytSong)?.kind === "undone";
    if (original === null || !swapsOnItsOwn(video, original, undone)) return [];
    return [
      {
        itemId: entry.itemId,
        from: entry.ytSong,
        ytSong: writeSwappedEntrySong(original, video, now),
        original,
      },
    ];
  });

/**
 * The music videos [entries] hold that Wave looks for an original of: those that would swap
 * once one is found (`swapsOnItsOwn`), as `originalSearchesDue` takes them.
 */
export const entryMusicVideos = (entries: readonly SwappableEntry[]): YtAlbumSong[] =>
  entries.flatMap((entry) => {
    const stored = readPlaylistEntrySong(entry.ytSong);
    if (stored?.source !== "stream") return [];
    const undone = readEntrySwapMark(entry.ytSong)?.kind === "undone";
    return isMusicVideo(entryVideoType(stored.song)) && !undone ? [stored.song] : [];
  });

/**
 * One playlist entry swapped on its own: the video it held and the original it holds now. The
 * entry keeps its id, place, date and adder, so a collaborative playlist's entry is still
 * whoever added it.
 */
export interface EntrySwap {
  /** The entry's sync id, the same on every phone and for every member. */
  readonly entry: string;
  readonly playlistId: number;
  readonly video: YtAlbumSong;
  readonly original: YtAlbumSong;
  readonly at: number;
}

/** The swap the entry [syncId] of [playlistId] holds in [ytSong], or null when it holds none. */
export const entrySwapOf = (
  syncId: string,
  playlistId: number,
  ytSong: string,
): EntrySwap | null => {
  const mark = readEntrySwapMark(ytSong);
  if (mark?.kind !== "swapped") return null;
  const original = readPlaylistYtSong(ytSong);
  return original === null
    ? null
    : { entry: syncId, playlistId, video: mark.video, original, at: mark.at };
};

/** The song the entry holds after Undo: the video again, marked so the entry stays out of later swaps. */
export const undoEntrySwap = (
  swap: EntrySwap,
): { readonly entry: string; readonly ytSong: string } => ({
  entry: swap.entry,
  ytSong: writeUndoneEntrySong(swap.video),
});

/** The swaps the page lists under Swapped for You, newest first. */
export const swapsNewestFirst = <S extends EntrySwap>(swaps: readonly S[]): S[] =>
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
  [...swaps].sort((a, b) => b.at - a.at || a.entry.localeCompare(b.entry));

/** What one pass or search run for originals did, for its app log line. */
export interface OriginalRun {
  /** The one-time pass over every playlist, or a later run. */
  readonly pass: boolean;
  /** Videos searched. */
  readonly asked: number;
  readonly found: number;
  readonly notFound: number;
  /** Entries swapped for their original. */
  readonly swapped: number;
}

/** The app log's line for [run]. */
// not UI text: the app log's line
export const originalRunLine = (run: OriginalRun): string =>
  `${run.pass ? "The one-time pass over every playlist" : "A search for music videos' originals"} asked ${run.asked}, found ${run.found}, swapped ${run.swapped} entries, not found ${run.notFound}`;
