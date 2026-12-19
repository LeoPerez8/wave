/**
 * Music videos in place of songs (docs/spec.md, Library Health › Music Videos): what kind of
 * video a Library file or a playlist entry is, when its original is searched again, and the
 * automatic swap of a playlist entry for its original, with its undo.
 */

import type { YtSong } from "./ytMusic.ts";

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
 * A Library file's kind when none was recorded: a file with a video id that came without an
 * album (the index files it under "Unknown Album" and no Deezer match gave it one) is a video.
 */
export const inferredTrackVideoType = (track: {
  readonly videoType: VideoType | null;
  readonly albumless: "song" | "video" | null;
}): VideoType | null => track.videoType ?? (track.albumless === "video" ? "video" : null);

/**
 * A playlist entry's kind: what its stored song says, or, for an entry stored before the kind
 * was kept, a video when the official music video fallback matched it.
 */
export const entryVideoType = (
  song: Pick<YtSong, "videoType">,
  fromVideoFallback = false,
): VideoType | null => recordedVideoType(song.videoType) ?? (fromVideoFallback ? "omv" : null);

/** Whether [type] is a music video, official or not, rather than a song's own audio. */
export const isMusicVideo = (type: VideoType | null): boolean =>
  type === "omv" || type === "ugc" || type === "video";

/** How long a video whose original wasn't found waits before it is searched again. */
export const ORIGINAL_SEARCH_AGAIN_MS = 30 * 24 * 60 * 60 * 1000;

/** The last search for a video's original: when, and the original it found (null: none). */
export interface OriginalSearch {
  readonly at: number;
  readonly found: YtSong | null;
}

/**
 * Whether a video's original is due a search at [now]: never searched, or not found 30 days
 * ago or more. A found original is never searched again.
 */
export const originalSearchDue = (last: OriginalSearch | null, now: number): boolean =>
  last === null || (last.found === null && now - last.at >= ORIGINAL_SEARCH_AGAIN_MS);

/**
 * One playlist entry swapped on its own: the video it held and the original it holds now. The
 * entry keeps its id, place, date and adder, so a collaborative playlist's entry is still
 * whoever added it.
 */
export interface EntrySwap {
  /** The entry's sync id, the same on every phone and for every member. */
  readonly entry: string;
  readonly playlistId: number;
  readonly video: YtSong;
  readonly original: YtSong;
  readonly at: number;
}

/**
 * Whether the entry [entry] holding [video] swaps for [original] now: it holds a music video, an
 * original was found, and nobody undid a swap of it before ([undone], by entry), so Undo holds.
 */
export const swapsOnItsOwn = (
  entry: string,
  video: Pick<YtSong, "videoType"> & { readonly videoId: string },
  original: YtSong | null,
  undone: ReadonlySet<string>,
  fromVideoFallback = false,
): boolean =>
  original !== null &&
  original.videoId !== video.videoId &&
  isMusicVideo(entryVideoType(video, fromVideoFallback)) &&
  !undone.has(entry);

/** The song the entry holds after Undo: the video again. The entry stays out of later swaps. */
export const undoEntrySwap = (
  swap: EntrySwap,
): { readonly entry: string; readonly song: YtSong } => ({
  entry: swap.entry,
  song: swap.video,
});

/** The swaps the page lists under Swapped Automatically, newest first. */
export const swapsNewestFirst = (swaps: readonly EntrySwap[]): EntrySwap[] =>
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh copy; Hermes lacks toSorted
  [...swaps].sort((a, b) => b.at - a.at || a.entry.localeCompare(b.entry));
