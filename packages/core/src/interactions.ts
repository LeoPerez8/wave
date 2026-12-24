/**
 * Counts every interaction, timed or not (#2786), so the app log says what share of real use has
 * a speed measurement. Totals per kind and screen only: a screen is a route's pattern or a
 * surface's name, never an id, a name or typed text.
 */

/** The interactions Wave counts without timing them. */
export type CountedKind =
  | "scroll"
  | "typing"
  | "skip"
  | "playPause"
  | "seek"
  | "swipe"
  | "menuAction"
  | "switch"
  | "unknown";

/** Each kind's name in the app log. */
export const COUNTED_KIND_NAMES: Readonly<Record<CountedKind, string>> = {
  scroll: "scroll",
  typing: "typing",
  skip: "skip",
  playPause: "play or pause",
  seek: "seek",
  swipe: "swipe",
  menuAction: "menu action",
  switch: "switch",
  unknown: "unknown",
};

export interface InteractionCount {
  readonly kind: CountedKind;
  readonly screen: string;
  readonly count: number;
}

/** What a timed step came from: its touch, if one made it, and the screen it began on. */
export interface TimedInteraction {
  readonly touch: number | null;
  readonly screen: string;
}

/**
 * Counts a touch once. Its kind is known only after it began (a scroll starting, a button's
 * handler, a swipe let go), so it stays open until the next touch or the end of the window. A
 * timed step takes it whole; else the first kind to claim it counts; else it's unknown.
 */
export interface InteractionCounter {
  /** The screen (a route's pattern) or surface in front, for what begins from now on. */
  readonly showing: (screen: string) => void;
  /** The first finger went down on Wave. */
  readonly touchStarted: () => void;
  /** A native scroll, a gesture or the system took the touch over. */
  readonly touchTaken: () => void;
  /** The open touch was a [kind]; with none open (a screen reader's action), one is counted. */
  readonly claim: (kind: CountedKind) => void;
  /** One more [kind], which no touch on Wave made (a key of the keyboard). */
  readonly count: (kind: CountedKind) => void;
  /** Android's Back came: only an unclaimed touch the system took over can have been its gesture. */
  readonly back: () => void;
  /** A timed step began: it counts among the timed kinds, so its touch doesn't here. */
  readonly timed: () => TimedInteraction;
  /** [step] ended without counting as timed (a hold that opened no menu): its touch counts here. */
  readonly untimed: (step: TimedInteraction) => void;
  /** No kind can claim the open touch any more (Wave left the screen). */
  readonly settle: () => void;
  /** The totals so far, most first, and starts over. */
  readonly take: () => readonly InteractionCount[];
}

export const createInteractionCounter = (): InteractionCounter => {
  let screen = "/";
  let lastTouch = 0;
  /** The open touch; its fields are reused, so a touch allocates nothing. */
  let open = false;
  let touchScreen = screen;
  let taken = false;
  let timed = false;
  let claimed: CountedKind | null = null;
  // Bounded by the kinds and the route patterns.
  const totals = new Map<string, Map<CountedKind, number>>();

  const add = (kind: CountedKind, on: string): void => {
    let kinds = totals.get(on);
    if (kinds === undefined) totals.set(on, (kinds = new Map()));
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  };
  const settle = (): void => {
    if (open && !timed) add(claimed ?? "unknown", touchScreen);
    open = false;
  };

  return {
    showing: (next) => {
      screen = next;
    },
    touchStarted: () => {
      settle();
      open = true;
      lastTouch++;
      touchScreen = screen;
      taken = false;
      timed = false;
      claimed = null;
    },
    touchTaken: () => {
      taken = true;
    },
    claim: (kind) => {
      if (open) claimed ??= kind;
      else add(kind, screen);
    },
    count: (kind) => add(kind, screen),
    back: () => {
      if (!taken || timed || claimed !== null) settle();
    },
    timed: () => {
      if (!open) return { touch: null, screen };
      timed = true;
      return { touch: lastTouch, screen: touchScreen };
    },
    untimed: (step) => {
      if (open && step.touch === lastTouch) timed = false;
      else add("unknown", step.screen);
    },
    settle,
    take: () => {
      settle();
      const counts = [...totals].flatMap(([on, kinds]) =>
        [...kinds].map(([kind, count]) => ({ kind, screen: on, count })),
      );
      totals.clear();
      return counts.sort((a, b) => b.count - a.count);
    },
  };
};

/**
 * A route's segments (expo-router's `useSegments`) as the screen its interactions count under:
 * the route's file path without its groups, so `/artist/[id]` for every artist.
 */
export const interactionScreen = (segments: readonly string[]): string =>
  `/${segments.filter((segment) => !(segment.startsWith("(") && segment.endsWith(")"))).join("/")}`;
