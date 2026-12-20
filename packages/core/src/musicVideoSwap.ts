/**
 * Music videos in place of songs (docs/spec.md, Library › Music videos without an album): what
 * kind of video a Library file or a playlist entry is. Library Health's swap for the original
 * reads it.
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
 * The kind of the video [videoId] a download saved, for song [song]: what YouTube said of the
 * video it served ([served], its `musicVideoType`), else the song's own listed kind when the
 * video is the song's own. Null without a video (a Soulseek download) or when nothing says.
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
