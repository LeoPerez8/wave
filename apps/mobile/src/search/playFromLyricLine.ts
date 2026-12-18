/**
 * A lyric result's time button: the song plays as a tap on its row plays it
 * (`playSearchSong`, Core's `searchSongTap`), loaded at 2 s before the found
 * line so nothing of its start is heard. When the song is already the current
 * one it only seeks there, and plays if paused (Core's `lyricLineTap`).
 */
import { currentEntry, lyricLineTap, ytTrackId } from "@wave/core";

import { resumePlayback, seekTo } from "@/playback/actions";
import { playbackState } from "@/playback/Player";
import { queueState } from "@/playback/Queue";

import type { LocalLyricsHit } from "./lyricsSearch";
import { playSearchSong } from "./playSearchSong";

/** The queue's track id the hit's song plays under. */
const queueIdOf = (hit: LocalLyricsHit): string =>
  hit.source === "library" ? String(hit.song.id) : ytTrackId(hit.song.videoId);

export const playFromLyricLine = async (hit: LocalLyricsHit, timeMs: number): Promise<void> => {
  const tap = lyricLineTap(timeMs, {
    current: currentEntry(queueState.get())?.trackId === queueIdOf(hit),
    playing: playbackState.get().playWhenReady,
  });
  if (tap.kind === "seek") {
    seekTo(tap.positionMs, "lyric");
    if (tap.play) await resumePlayback();
    return;
  }
  await playSearchSong(
    hit.source === "library"
      ? { source: "library", track: hit.song }
      : { source: "stream", song: hit.song },
    tap.startPositionMs,
  );
};
