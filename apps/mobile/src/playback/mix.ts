import { makeExternalStore } from "@wave/client/externalStore";

import type { ItemTransitionEvent, SongsJoinedEvent } from "@/native/wavePlayer";

/**
 * How crossfade brought the playing song in, which the player's cover turns with; null once
 * something else moves playback. It outlasts the overlap: the cover may still be turning.
 */
export const mixState = makeExternalStore<SongsJoinedEvent | null>(null);

/** Whether the player reported the move to its song: moves before that are older than the mix. */
let arrived = false;

export const mixStarted = (mix: SongsJoinedEvent): void => {
  arrived = false;
  mixState.set(mix);
};

/** The player moved: the mix ends once playback leaves its song. */
export const mixMoved = ({ itemId }: Pick<ItemTransitionEvent, "itemId">): void => {
  if (mixState.get()?.itemId === itemId) arrived = true;
  else if (arrived) mixEnded();
};

/** A seek or a failure in the song. */
export const mixEnded = (): void => mixState.set(null);
