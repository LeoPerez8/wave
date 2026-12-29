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
  | "songTap"
  | "drag"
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
  songTap: "song tap",
  drag: "drag",
  unknown: "unknown",
};

/** Temporary drag id, local to the runtime. Only the rate reaches the log. */
export interface ScrollReading {
  readonly id: number;
  readonly lostMsPerSecond: number;
}

export interface InteractionCount {
  readonly scrollRates?: readonly number[];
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
 * How long a touch stays live once its end is heard: its press's handler runs by then, and what
 * begins later has another cause.
 */
export const TOUCH_GRACE_MS = 300;
/** A finger lifted farther than this from where it went down dragged, in dp. */
const DRAG_DISTANCE = 8;

/**
 * Counts a touch once. Its kind is known only after it began (a scroll starting, a button's
 * handler, a swipe let go), so it stays open until the next touch, or until its grace after a
 * lift; one a gesture took over has its lift unheard, so it waits for the next touch. A timed step
 * takes it whole; else the first kind to claim it counts; else it's a drag if it was taken over or
 * lifted away from its start, and unknown if not.
 */
export interface InteractionCounter {
  /** The screen (a route's pattern) or surface in front, for what begins from now on. */
  readonly showing: (screen: string) => void;
  /** The first finger went down on Wave, at [x], [y] in dp. */
  readonly touchStarted: (x: number, y: number) => void;
  /** The last finger lifted at [x], [y]. */
  readonly touchLifted: (x: number, y: number) => void;
  /** A native scroll, a gesture or the system took the touch over. */
  readonly touchTaken: () => void;
  /** Only a drag that claimed its own touch can supply a scroll reading. */
  readonly claimScroll: (id: number) => boolean;
  /** The open touch was a [kind]; with none open (a screen reader's action), one is counted. */
  readonly claim: (kind: CountedKind) => void;
  /** One more [kind], which no touch on Wave made (a key of the keyboard). */
  readonly count: (kind: CountedKind) => void;
  /** Android's Back came: only an unclaimed touch the system just took over can be its gesture. */
  readonly back: () => void;
  /** A timed step began: it counts among the timed kinds, so its touch doesn't here. */
  readonly timed: () => TimedInteraction;
  /** [step] ended without counting as timed (a hold that opened no menu): its touch counts here. */
  readonly untimed: (step: TimedInteraction) => void;
  /**
   * Wave left the screen, so no kind can claim the open touch any more. An unclaimed one the
   * system just took over was probably Android's Home gesture, and isn't counted.
   */
  readonly left: () => void;
  /** The totals so far, most first, and starts over. A touch still open counts in the next ones. */
  readonly take: (readings?: readonly ScrollReading[]) => readonly InteractionCount[];
}

/** [now] is a clock in ms, read as each touch ends and as something claims one. */
export const createInteractionCounter = (now: () => number): InteractionCounter => {
  let screen = "/";
  let lastTouch = 0;
  /** The open touch; its fields are reused, so a touch allocates nothing. */
  let open = false;
  let touchScreen = screen;
  let startX = 0;
  let startY = 0;
  /** When its end was heard, or null while the finger is down. */
  let endedAt: number | null = null;
  let taken = false;
  let dragged = false;
  let timed = false;
  let claimed: CountedKind | null = null;
  // Bounded by the kinds and the route patterns.
  const totals = new Map<string, Map<CountedKind, number>>();

  const add = (kind: CountedKind, on: string): void => {
    let kinds = totals.get(on);
    if (kinds === undefined) totals.set(on, (kinds = new Map()));
    kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
  };
  const drags = new Map<number, string>();
  let drag: number | undefined;
  const settle = (): void => {
    if (open && !timed) add(claimed ?? (dragged ? "drag" : "unknown"), touchScreen);
    if (open && !timed && drag !== undefined) drags.set(drag, touchScreen);
    drag = undefined;
    open = false;
  };
  const live = (): boolean => endedAt === null || now() - endedAt < TOUCH_GRACE_MS;
  /** Whether a touch is open for what happens now. */
  const touched = (): boolean => {
    if (open && !taken && !live()) settle();
    return open;
  };
  /** The system may have just taken the open touch over for a gesture of its own. */
  const systemGesture = (): boolean => taken && !timed && claimed === null && live();

  return {
    showing: (next) => {
      screen = next;
    },
    touchStarted: (x, y) => {
      settle();
      open = true;
      lastTouch++;
      touchScreen = screen;
      startX = x;
      startY = y;
      endedAt = null;
      taken = false;
      dragged = false;
      timed = false;
      claimed = null;
    },
    touchLifted: (x, y) => {
      if (endedAt !== null) return;
      endedAt = now();
      dragged = Math.hypot(x - startX, y - startY) > DRAG_DISTANCE;
    },
    touchTaken: () => {
      if (endedAt !== null) return;
      endedAt = now();
      taken = true;
      dragged = true;
    },
    claimScroll: (id) => {
      if (!touched()) {
        add("scroll", screen);
        drags.set(id, screen);
      } else {
        if (claimed !== null || timed) return false;
        claimed = "scroll";
        drag = id;
      }
      return true;
    },
    claim: (kind) => {
      if (touched()) claimed ??= kind;
      else add(kind, screen);
    },
    count: (kind) => add(kind, screen),
    back: () => {
      if (!systemGesture()) settle();
    },
    timed: () => {
      if (!touched()) return { touch: null, screen };
      timed = true;
      return { touch: lastTouch, screen: touchScreen };
    },
    untimed: (step) => {
      if (open && step.touch === lastTouch) timed = false;
      else add("unknown", step.screen);
    },
    left: () => {
      if (systemGesture()) open = false;
      else settle();
    },
    take: (readings = []) => {
      const rates = new Map<string, number[]>();
      for (const { id, lostMsPerSecond } of readings) {
        const on = drags.get(id);
        if (on === undefined || !Number.isFinite(lostMsPerSecond) || lostMsPerSecond < 0) continue;
        drags.delete(id);
        const samples = rates.get(on) ?? [];
        samples.push(lostMsPerSecond);
        rates.set(on, samples);
      }
      drags.clear();
      const counts = [...totals].flatMap(([on, kinds]) =>
        [...kinds].map(([kind, count]) => ({
          kind,
          screen: on,
          count,
          ...(kind === "scroll" && rates.has(on) ? { scrollRates: rates.get(on)! } : {}),
        })),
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
