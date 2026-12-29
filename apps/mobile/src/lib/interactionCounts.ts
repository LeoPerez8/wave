import {
  createInteractionCounter,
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
let scrollPort:
  { begin(id: number, screen: string, tag: number): void; end(id: number): void } | undefined;
export const registerScrollTiming = (port: NonNullable<typeof scrollPort>): void => {
  scrollPort = port;
};
let serial = 0;
let active: number | undefined;
export const endScroll = (id = active): void => {
  if (id === undefined || id !== active) return;
  active = undefined;
  scrollPort?.end(id);
};
export const beginScroll = (tag: number | null): number => {
  endScroll();
  interactionCounter.claim("scroll");
  active = ++serial;
  if (tag !== null) scrollPort?.begin(active, surface ?? route, tag);
  return active;
};
let shown = "/";
const show = (): void => {
  const next = surface ?? route;
  if (shown !== next) endScroll();
  shown = next;
  interactionCounter.showing(next);
};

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
/** A field's text changed under the keyboard, which is no touch on Wave. */
export const countTyping = (): void => interactionCounter.count("typing");
