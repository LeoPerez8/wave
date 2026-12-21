/**
 * What YouTube answers about a playlist entry's video while it plays (docs/spec.md, Library
 * Health › Playlists, Unavailable): that it's unavailable, or that it plays after all. The
 * player reports both here; the Playlists count (`playlistHealth.ts`) writes the mark on the
 * entries holding the video, or takes it off, and keeps which videos are marked, so playing reads
 * nothing unless a marked video plays. A leaf, so playback reports without importing the store.
 */
import { makeExternalStore } from "@wave/client/externalStore";

/** The video ids marked gone on some live entry, as the Playlists count last read them. */
export const goneVideoIds = makeExternalStore<ReadonlySet<string>>(new Set());

/** Writes what YouTube answered of [videoId]: gone, or playing after all. */
type VideoAnswer = (videoId: string, gone: boolean) => void;

let answer: VideoAnswer | null = null;

/** The Playlists count takes YouTube's answers from now on. */
export const answerVideos = (write: VideoAnswer): void => {
  answer = write;
};

/** YouTube answered that [videoId] is unavailable: the entries holding it are marked so. */
export const videoGone = (videoId: string): void => {
  if (!goneVideoIds.get().has(videoId)) answer?.(videoId, true);
};

/** [videoId] plays: if it was marked gone, its entries lose the mark. A Set lookup otherwise. */
export const videoStreamed = (videoId: string): void => {
  if (goneVideoIds.get().has(videoId)) answer?.(videoId, false);
};
