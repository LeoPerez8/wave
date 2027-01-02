import { useEffect, useState } from "react";

import { onMemoryWarning } from "../lib/memoryWarnings.ts";
import { relatedLoaded } from "./relatedSongs";

interface Held {
  readonly reading: boolean;
  readonly trackId: string | null;
  readonly videoId: string | null | undefined;
}

const NOTHING: Held = { reading: false, trackId: null, videoId: undefined };

/**
 * The video id whose songs Related keeps drawn for [trackId] out of use (#3495): the one it last
 * read ([videoId], while it [reads]), if its songs had loaded by then. A loading or a failed one
 * isn't kept, so the next open reads it again. Undefined with none. Another song or, out of use, a
 * memory warning lets go of it.
 */
export const useKeptRelated = (
  reads: boolean,
  trackId: string | null,
  videoId: string | null | undefined,
): string | undefined => {
  const [held, setHeld] = useState(NOTHING);
  if (reads) {
    if (!held.reading || held.trackId !== trackId || held.videoId !== videoId)
      setHeld({ reading: true, trackId, videoId });
  } else if (held.reading) {
    setHeld(relatedLoaded(held.videoId) ? { ...held, reading: false } : NOTHING);
  } else if (held !== NOTHING && held.trackId !== trackId) {
    setHeld(NOTHING);
  }
  useEffect(() => onMemoryWarning(() => setHeld((now) => (now.reading ? now : NOTHING))), []);
  return reads || held.reading || held.trackId !== trackId
    ? undefined
    : (held.videoId ?? undefined);
};
