import { currentEntry, parseTrackId, streamedSongCover } from "@wave/core";
import { subscribeAll } from "@wave/client/externalStore";
import { queueState } from "@/playback/Queue";
import { queueTracks, type QueueTrack } from "@/playback/queueTracks";

export const subscribeQueueAndTracks = subscribeAll(queueState, queueTracks);

/** Native playback can cross a track boundary before the queue index catches up. */
export function playingStream(itemKey: string): QueueTrack | null {
  const queue = queueState.get();
  const current = currentEntry(queue);
  const entry = current?.key === itemKey ? current : queue.entries.find((e) => e.key === itemKey);
  if (!entry || parseTrackId(entry.trackId)?.kind !== "yt") return null;
  return queueTracks.get().get(entry.trackId) ?? null;
}

/** Keep the row's cover while playback fetches the full-size image. */
export function playingThumbnail(track: QueueTrack | null, enabled: boolean): string | undefined {
  return (
    track?.thumbPath ?? (enabled && track?.ytSong ? streamedSongCover(track.ytSong) : undefined)
  );
}
