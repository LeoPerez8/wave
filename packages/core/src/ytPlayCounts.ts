/**
 * YouTube play counts (#2113): how many times a song was played or viewed, as
 * the YouTube Music answers Wave already reads say it ("847M views", "13K
 * views"). Each device keeps the latest count per video with when it was
 * seen; nothing asks for one and nothing is synced.
 */
import { CATALOG_UNSEEN_MS } from "./candidateCatalog.ts";
import type { YtSong } from "./ytMusic.ts";

/** A video's play or view count, as an answer seen at [seenAt] said it. */
export interface YtPlayCount {
  readonly videoId: string;
  readonly views: number;
  readonly seenAt: number;
}

/** The most counts a device keeps; past it, the least recently seen leave. */
export const PLAY_COUNTS_MOST = 20_000;

/** A count no answer repeated for this long leaves, as an unseen catalog song does (60 days). */
export const PLAY_COUNT_UNSEEN_MS = CATALOG_UNSEEN_MS;

/**
 * The counts [songs] (one answer's) carry, seen at [at]: one per video, the
 * last listed. A song without a count, or with one that isn't a finite
 * non-negative number, is left out; a fraction is rounded.
 */
export const ytPlayCountsSeen = (
  songs: Iterable<Pick<YtSong, "videoId" | "views">>,
  at: number,
): YtPlayCount[] => {
  const seen = new Map<string, YtPlayCount>();
  for (const { videoId, views } of songs) {
    if (typeof views !== "number" || !Number.isFinite(views) || views < 0) continue;
    seen.delete(videoId);
    seen.set(videoId, { videoId, views: Math.round(views), seenAt: at });
  }
  return [...seen.values()];
};

/** The count kept of one video: [seen] unless [held] was seen later. */
export const newerPlayCount = (held: YtPlayCount | undefined, seen: YtPlayCount): YtPlayCount =>
  held !== undefined && held.seenAt > seen.seenAt ? held : seen;

/** [held] (counts waiting to be written, by video) with [seen] over it, by `newerPlayCount`. */
export const withPlayCounts = (
  held: ReadonlyMap<string, YtPlayCount>,
  seen: readonly YtPlayCount[],
): Map<string, YtPlayCount> => {
  const merged = new Map(held);
  for (const count of seen)
    merged.set(count.videoId, newerPlayCount(merged.get(count.videoId), count));
  return merged;
};
