import { makeExternalStore } from "@wave/client/externalStore";

import type { CrossfadeEndedEvent, CrossfadeStartedEvent } from "@/native/wavePlayer";

/** The crossfade under way, which the player's cover turns with; null while none is. */
export const mixState = makeExternalStore<CrossfadeStartedEvent | null>(null);

export const mixStarted = (mix: CrossfadeStartedEvent): void => mixState.set(mix);

/** Its outgoing song went silent or was cut off. The end of an earlier mix leaves this one. */
export const mixEnded = ({ fade }: Pick<CrossfadeEndedEvent, "fade">): void =>
  mixState.update((mix) => (mix?.fade === fade ? null : mix));
