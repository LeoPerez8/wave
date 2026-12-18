/**
 * A lyric result's time button: the song plays as a tap on its row plays it
 * (`playSearchSong`, Core's `searchSongTap`), loaded at 2 s before the found
 * line so nothing of its start is heard. When the song is already the current
 * one, under either of its ids (Core's `isSongTrack`), it only seeks there, and
 * plays if paused (Core's `lyricLineTap`).
 */
import { currentEntry, isSongTrack, lyricLineTap, parseTrackId } from "@wave/core";

import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { resumePlayback, seekTo } from "@/playback/actions";
import { playbackState } from "@/playback/Player";
import { queueState } from "@/playback/Queue";
import { currentLibraryFinder } from "@/ytmusic/libraryFinder";

import type { LocalLyricsHit } from "./lyricsSearch";
import { playSearchSong } from "./playSearchSong";

/** The YouTube video the Library song [id] was downloaded from, or null. */
const libraryVideoId = (id: number): Promise<string | null> =>
  appRuntime
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    .runPromise(LibraryStore.use((store) => store.videoIds([id])))
    .then((ids) => ids.get(id) ?? null)
    .catch(() => null);

/**
 * Whether [hit]'s song is the queue's [current] entry. A row's tap plays a streamed song from
 * the Library's file when it has one (`playSearchSong`), and a Library song may be playing from
 * its stream, so the other id is read only when the current entry goes by that kind.
 */
const isCurrent = async (hit: LocalLyricsHit, current: string | null): Promise<boolean> => {
  const kind = current === null ? null : (parseTrackId(current)?.kind ?? null);
  if (kind === null) return false;
  if (hit.source === "library")
    return isSongTrack(current, {
      libraryId: hit.song.id,
      videoId: kind === "yt" ? await libraryVideoId(hit.song.id) : null,
    });
  const find = kind === "library" ? await currentLibraryFinder().catch(() => null) : null;
  return isSongTrack(current, {
    libraryId: find?.(hit.song)?.id ?? null,
    videoId: hit.song.videoId,
  });
};

export const playFromLyricLine = async (hit: LocalLyricsHit, timeMs: number): Promise<void> => {
  const tap = lyricLineTap(timeMs, {
    current: await isCurrent(hit, currentEntry(queueState.get())?.trackId ?? null),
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
