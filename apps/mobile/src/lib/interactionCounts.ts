import {
  createInteractionCounter,
  createScrollDrags,
  interactionScreen,
  type CountedKind,
  type InteractionCounter,
} from "@wave/core";

/**
 * Counts what Wave doesn't time, for the app log's "Speed since" line (#2786). Kept apart from
 * `lib/timing`, which reaches native modules: the shared controls that count (a scroll view, a
 * switch, a menu row, the player's commands) import only this. Counting adds to a number in
 * memory; the timing session reads the totals when it writes its summary.
 */
export const interactionCounter: InteractionCounter = createInteractionCounter(() =>
  performance.now(),
);

let route = "/";
let surface: string | undefined;
const show = (): void => interactionCounter.showing(surface ?? route);

/** The route in front, from its [segments], so its interactions count under its pattern. */
export const showInteractionRoute = (segments: readonly string[]): void => {
  route = interactionScreen(segments);
  show();
};
/** A surface over the routes (Now Playing), or undefined once it's gone. */
export const showInteractionSurface = (name: string | undefined): void => {
  surface = name;
  show();
};

/** The surface over the routes (Now Playing), if one is up. */
export const interactionSurface = (): string | undefined => surface;

/** The finger's touch was a [kind]. A touch that made a timed step stays that step's. */
export const countInteraction = (kind: CountedKind): void => interactionCounter.claim(kind);
/** When each scroll began and on which screen, for how smooth it was (#2874). */
export const scrollDrags = createScrollDrags();
/** A finger began to scroll a list. */
export const countScroll = (): void => {
  countInteraction("scroll");
  scrollDrags.began(performance.now(), surface ?? route);
};
/** A field's text changed under the keyboard, which is no touch on Wave. */
export const countTyping = (): void => interactionCounter.count("typing");
