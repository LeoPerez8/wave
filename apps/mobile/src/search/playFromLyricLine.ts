/**
 * A lyric result's time button: the song plays as a tap on its row plays it
 * (`playSearchSong`), from 2 s before the found line (Core's `lyricJumpStart`).
 * When the song is already the one playing, it only seeks: the queue stays.
 */
import { currentEntry, lyricJumpStart, ytTrackId } from "@wave/core";

import { seekTo } from "@/playback/actions";
import { queueState } from "@/playback/Queue";

import type { LocalLyricsHit } from "./lyricsSearch";
import { playSearchSong } from "./playSearchSong";

/** The queue's track id the hit's song plays under. */
const queueIdOf = (hit: LocalLyricsHit): string =>
  hit.source === "library" ? String(hit.song.id) : ytTrackId(hit.song.videoId);

export const playFromLyricLine = async (hit: LocalLyricsHit, timeMs: number): Promise<void> => {
  const start = lyricJumpStart(timeMs);
  if (currentEntry(queueState.get())?.trackId === queueIdOf(hit)) {
    seekTo(start, "lyric");
    return;
  }
  await playSearchSong(
    hit.source === "library"
      ? { source: "library", track: hit.song }
      : { source: "stream", song: hit.song },
  );
  // Design proposal: the play request has no start position yet. The ticket adds
  // `startPositionMs` to it (Media3's `setMediaItems(items, startIndex, startPositionMs)`), so
  // the song never sounds from 0:00 first. Until then this seeks once it has started.
  seekTo(start, "lyric");
};
