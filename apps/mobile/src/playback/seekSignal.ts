import type { SeekSource } from "@wave/core";

import { makeExternalStore } from "@wave/client/externalStore";

export interface SeekSignal {
  readonly sequence: number;
  readonly positionMs: number;
  readonly source: SeekSource | null;
}

/** The last explicit seek, including its origin, for visible playback feedback. */
export const seekSignal = makeExternalStore<SeekSignal>({
  sequence: 0,
  positionMs: 0,
  source: null,
});

/** Publishes an explicit seek after the optimistic position has been updated. */
export const recordSeek = (positionMs: number, source: SeekSource): void => {
  seekSignal.update((previous) => ({
    sequence: previous.sequence + 1,
    positionMs,
    source,
  }));
};
