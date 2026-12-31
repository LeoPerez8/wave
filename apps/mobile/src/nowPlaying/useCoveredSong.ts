import type { EntryAdder } from "@wave/core";
import { useCallback, useEffect, useState } from "react";

import type { PlaybackState } from "@/playback/Player";

/** The longest a song waits for its cover, in ms: the cover's placeholder shows in its place then. */
const COVER_WITHIN = 400;

type Song = {
  readonly item: NonNullable<PlaybackState["item"]>;
  readonly adder: EntryAdder | undefined;
};

/**
 * The song a header shows: the playing one ([item], [adder]), once its cover has loaded out of
 * sight (#3358). Until then all of the last one stays, and the two trade places in one commit: a
 * fade needs frames that a busy phone doesn't have, so parts of a song went missing or came apart.
 * With no other cover to wait for, or when not [visible], the song is there at once.
 */
export function useCoveredSong(
  item: Song["item"],
  adder: Song["adder"],
  visible: boolean,
): {
  readonly song: Song;
  /** The covers to draw by key, the one in sight first; the other calls `ready` once loaded. */
  readonly covers: readonly { readonly key: string; readonly uri: string | undefined }[];
  readonly ready: (key: string) => void;
} {
  const [shown, setShown] = useState({ item, adder, key: item.id });
  const [ready, setReady] = useState<string | null>(null);
  const uri = item.artworkUri ?? undefined;
  const shownUri = shown.item.artworkUri ?? undefined;
  // The same cover stays the view it is.
  const key = item.id === shown.item.id || uri === shownUri ? shown.key : item.id;
  const waits = visible && key !== shown.key && uri !== undefined && ready !== key;
  if (!waits && (shown.item !== item || shown.adder !== adder)) {
    setShown({ item, adder, key });
    // Should this song come back, its cover has to load again.
    setReady(null);
  }
  const waited = waits ? key : null;
  useEffect(() => {
    if (waited === null) return;
    const limit = setTimeout(() => setReady(waited), COVER_WITHIN);
    return () => clearTimeout(limit);
  }, [waited]);
  return {
    song: waits ? shown : { item, adder },
    covers: waits
      ? [
          { key: shown.key, uri: shownUri },
          { key, uri },
        ]
      : [{ key, uri }],
    ready: useCallback((loaded: string) => setReady(loaded), []),
  };
}
