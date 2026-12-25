/**
 * Made-up songs for canvas scenarios, saved into the page's database as a scan would save them:
 * each with a made-up cover (a data URI) and loudness tags, so nothing asks the network or reads
 * a file for them.
 */
import type { IndexedTrack } from "@wave/client";
import { normalizeTrack, type RawTrack } from "@wave/core";

import { madeUpPicture } from "./madeUpPicture";

/** [count] made-up covers, `[prefix]-0` on, their pictures from the [from]th. */
export const madeUpCovers = (prefix: string, count: number, from = 0) =>
  Array.from({ length: count }, (_, index) => ({
    hash: `${prefix}-${index}`,
    path: madeUpPicture(from + index),
    thumbPath: madeUpPicture(from + index),
    palette: {},
  }));

/** A made-up song from its [tags], with the cover [artworkHash]. */
export const madeUpTrack = (
  tags: RawTrack,
  artworkHash: string,
  { hasLyrics, explicit }: Pick<IndexedTrack, "hasLyrics" | "explicit">,
): IndexedTrack => ({
  ...normalizeTrack(tags),
  sizeBytes: 4_000_000,
  modifiedAt: 1,
  sampleRate: 44_100,
  bitrateKbps: 256,
  artworkHash,
  hasLyrics,
  // Tagged, so a song played here is never measured: the canvas has no file to read.
  loudness: { trackGainDb: -6, trackPeak: 0.9, albumGainDb: -6, albumPeak: 0.9 },
  explicit,
});
