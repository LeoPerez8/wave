import type { TimingKind } from "@wave/core";

import { onTimingTransition, timingTransitionEnd } from "@/lib/timing";

/** The steps a native stack's `transitionEnd` ends on the phone (`timingStackListeners`). */
const STACK_KINDS: ReadonlySet<TimingKind> = new Set([
  "push",
  "pop",
  "artistLink",
  "albumLink",
  "goToArtist",
]);

/**
 * The native stack's transition end, on the canvas. react-native-web's stack has no transition
 * and never sends `transitionStart` or `transitionEnd`, so a push or a pop never ended there: the
 * screen never settled (`isScreenSettled`), and what waits for it never ran, such as an artist
 * page's YouTube Music section. With no transition, a step's end is its start; it still settles
 * only once its screen has committed and drawn its content.
 */
export const endStackTransitions = (): (() => void) =>
  onTimingTransition((event) => {
    if (event.phase === "start" && STACK_KINDS.has(event.kind)) timingTransitionEnd(event.id);
  });
