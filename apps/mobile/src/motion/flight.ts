import { MOTION_MS, type FlightPage, type OverlayRect } from "@wave/core";
import type { ReactElement } from "react";
import { Dimensions } from "react-native";
import { Easing, makeMutable, type SharedValue } from "react-native-reanimated";
import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";

import { chromeReach } from "@/chrome/chromeReach";

import { onceMounted, onFlightClock } from "./flightClock";
import { COVERS_IN } from "./flightPath";
import {
  flightImageHeard,
  flightLanded,
  flightLeft,
  flightMoved,
  flightOver,
  flightReleased,
  flightReturns,
  flightTapped,
} from "./flightTiming";
import { inWindow, measureRectNow, type Measurable } from "./measureRect";
import { motionDuration } from "./motionDuration";

/**
 * A flight carries a cover, a portrait, a title or a shape from one place to another, drawn once
 * above every screen, card and Now Playing (`FlightLayer`, mounted at the root). Home to a page:
 *
 *   // The tap. Nothing renders and nothing waits: the push goes out in the same call.
 *   startFlight(`artist:${id}`, {
 *     ms: 620,
 *     underChrome: true, // the row scrolls under the mini player and the tab bar
 *     parts: {
 *       portrait: { draw: { image: uri }, from: { at: () => portrait.current, radius: 24 } },
 *       name: { draw: { text: name, weight: 500 }, from: { at: () => label.current, size: 15 } },
 *     },
 *   });
 *   router.push(page);
 *
 *   // The page. It lands there on its first layout, and flies home by itself when it unmounts.
 *   <FlightEnd flight={`artist:${id}`} part="portrait" radius={0}>…</FlightEnd>
 *   <FlightEnd flight={`artist:${id}`} part="name" size={26}>…</FlightEnd>
 *
 * - Both places on one screen: give each part its `to` as well, and it leaves at once.
 * - A card or a pane that closes before it unmounts calls `returnFlight(key)` as it starts to
 *   close. False means nothing will fly: close as usual. `onEnd("from")` says it got home.
 * - A source that moves by itself as the copies take off (a sheet closing): give it `now`.
 * - What moves along (rows stepping aside, a page rising): `useFlightProgress(key, rest)`.
 * - A list row hides what flew with `useFlightAway`, its one subscription, not a `FlightEnd`.
 * - `at` is asked again on the way back. For a recycled row return null once it shows another item.
 * - A text's view hugs its words; its left edge and its middle are what line up.
 *
 * An interrupted flight turns round from where it is. A part missing a place, off screen at its
 * source or whose image isn't ready hides nothing: its destination fades in. Without its `lead`
 * the whole flight gives way, so the rest never flies round something missing. With Remove
 * animations nothing flies and `startFlight` does nothing, so a caller never checks for it.
 */

/** A place on screen: its rect in the window, or how to read it when it's needed. */
type FlightSpot = OverlayRect | (() => Measurable | OverlayRect | null | undefined);

export interface FlightPlace {
  readonly at: FlightSpot;
  /**
   * A worklet: where a source that moves by itself is at this moment, `at` being where it was as
   * the flight began. The copy takes off from there, and goes home to wherever it is by then.
   */
  readonly now?: (() => OverlayRect) | undefined;
  /** Corner radius, in dp; square when left out. */
  readonly radius?: number | undefined;
  /** A text's font size there, before the phone's own text size. */
  readonly size?: number | undefined;
  /** Its text ignores the phone's own text size there, as an image's does. */
  readonly fixed?: boolean | undefined;
  /** A text's weight at the source, when it isn't the one it lands with. */
  readonly weight?: 400 | 500 | 600 | undefined;
  /** A text's or shape's colour there, when it changes on the way. */
  readonly colour?: string | undefined;
  /** 1 when left out: 0 for a shape that is only there while it flies. */
  readonly opacity?: number | undefined;
}

export type FlightDrawing =
  /** [preview] is a smaller copy already in memory, drawn under the image until it's decoded. */
  | {
      readonly image: string;
      readonly preview?: string | undefined;
      /** Drawn over it and stretched with it, showing from the first steps: a scrim. */
      readonly cover?: (() => ReactElement) | undefined;
    }
  | {
      readonly text: string;
      readonly weight?: 300 | 400 | 500 | 600 | undefined;
      /** Letter spacing at the larger of the two sizes, in dp. */
      readonly tracking?: number | undefined;
      /** [colour], or a tone of the theme; the foreground when both are left out. */
      readonly colour?: string | undefined;
      readonly tone?: "secondary" | undefined;
    }
  /** A plain shape, by its colour. */
  | { readonly shape: string }
  /**
   * Anything else (a glyph, a wrapped verse), laid out at `from`'s box and stretched to `to`'s. One
   * that [waits] calls `onDrawn` once it shows, as an image does by itself. A picture that grows is
   * laid out as a square of [side], its larger end: Android draws a half-faded copy at the size it is
   * laid out at, and stretched it is soft.
   */
  | {
      readonly node: (copy: FlightCopy) => ReactElement;
      readonly waits?: boolean | undefined;
      readonly side?: number | undefined;
    };

/** Whether a copy has something to load before it shows. */
export const loads = (draw: FlightDrawing): boolean =>
  "image" in draw || ("node" in draw && draw.waits === true);

export interface FlightCopy {
  readonly progress: SharedValue<number>;
  readonly onDrawn: () => void;
}

export interface FlightPart {
  readonly draw: FlightDrawing;
  readonly from: FlightPlace;
  /**
   * It goes out and doesn't come home once landed, but gives way with its page: a text's copy and its
   * page's own can't trade places in one frame there, and would be read twice.
   */
  readonly outward?: boolean | undefined;
  /** Left out when a `FlightEnd` on the next screen is the destination. */
  readonly to?: FlightPlace | undefined;
  /** The part of the flight it moves in, of 0 to 1; all of it when left out. */
  readonly window?: readonly [number, number] | undefined;
  /**
   * Landed, at the end of its window, it fades over its `FlightEnd`, which shows under it from then
   * on: what the copy covered comes in, and the swap can't be seen. Back begins the same way.
   */
  readonly dissolves?: boolean | undefined;
  /** How far its path arcs up at the middle, in dp. */
  readonly lift?: number | undefined;
  /**
   * The colour a text takes while something else in flight is under it: from `until[0]` to
   * `until[1]` it turns to it and from `until[2]` to `until[3]` back, as shares of the flight.
   */
  readonly over?: {
    readonly colour: string;
    readonly until: readonly [number, number, number, number];
  };
  /** How far its path swings to the right at the middle, in dp. */
  readonly swing?: number | undefined;
}

export interface FlightPlan {
  readonly parts: Readonly<Record<string, FlightPart>>;
  /** The part without which nothing flies. */
  readonly lead?: string | undefined;
  /** How long its destination may take to come, in ms. */
  readonly landWithin?: number | undefined;
  /** How long the page it opens waits for it to leave before fading in alone, in ms. */
  readonly takeOffWithin?: number | undefined;
  /** How long the whole way takes at Android's normal animation scale. */
  readonly ms?: number | undefined;
  readonly ease?: "inOut" | "out" | undefined;
  /**
   * Its copies stay mounted, unseen, while its page is the last one open: Back starts with the same
   * pictures, loaded already.
   */
  readonly keeps?: boolean | undefined;
  /**
   * It opens a stack page (`startPageFlight`), and only that page's own leaving takes it home: a head
   * that Find takes out of the page meanwhile doesn't.
   */
  readonly opensPage?: boolean | undefined;
  /** The kind of page it opens, for its lines in the app log (`flightTiming.ts`). */
  readonly page?: FlightPage | undefined;
  /** Its sources scroll under the floating chrome: one the chrome covers isn't flown. */
  readonly underChrome?: boolean | undefined;
  /** It arrived at its destination, or back home. */
  readonly onEnd?: ((at: "from" | "to") => void) | undefined;
}

/** Where a copy lands, and how much of it shows there. */
export type FlightGoal = OverlayRect & { readonly opacity: number };

interface PartState extends FlightPart {
  readonly fromRect: OverlayRect | undefined;
  readonly toRect: OverlayRect | undefined;
  /** Follows `toRect`, easing there when the destination moves under a copy already flying. */
  readonly toNow: SharedValue<FlightGoal> | undefined;
  /** Where it took off, for a source with a `now`. */
  readonly tookOff: SharedValue<OverlayRect> | undefined;
  readonly drawn: boolean;
}

export interface Flight {
  readonly plan: FlightPlan;
  /** Tells it from an earlier flight of the same key, whose copies it must not take over. */
  readonly born: number;
  readonly ms: number;
  readonly progress: SharedValue<number>;
  /** How far it had come as it turned round; 0 until it does. */
  readonly turned: SharedValue<number>;
  /** How much of its copies shows: 1 until the page they fly home to closes under them. */
  readonly shown: SharedValue<number>;
  /**
   * `waiting` for its destination, `loading` its copies, `flying`, or `resting` at its destination
   * with nothing drawn, able to fly home.
   */
  readonly stage: "waiting" | "loading" | "flying" | "resting";
  readonly towards: "from" | "to";
  /** Tells this leg's timers and completion from an earlier one's. */
  readonly leg: number;
  /** Counts its ways there and back; one that turns round midway is still the same. */
  readonly trip: number;
  readonly parts: Readonly<Record<string, PartState>>;
}

/** A destination that hasn't laid out by then opens as if nothing had been tapped. */
const LAND_WITHIN_MS = 400;
/** A copy not drawn by then stays out of the flight, so a slow image never holds it. */
const DRAW_WITHIN_MS = 100;
/**
 * The same for a flight that stays on its screen, with no page opening to cover the wait: about two
 * frames, or the tap would seem to have done nothing (#3358).
 */
const DRAW_IN_PLACE_WITHIN_MS = 32;
/** Flights kept to fly home: as many as the pushed screens kept (`docs/spec/performance.md`). */
const KEPT = 8;

/** Every flight by its key, the one started last at the end. */
let all: ReadonlyMap<string, Flight> = new Map();
let told = all;
const listeners = new Set<() => void>();
export const flights = {
  get: () => all,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

/** Tells who follows them of what changed since the last time, once. */
const tell = (): void => {
  if (told === all) return;
  told = all;
  for (const listener of listeners) listener();
};

/** The one landed flight whose copies stay mounted: that of the page opened last. */
export const keptFlight = (all: ReadonlyMap<string, Flight>): string | undefined => {
  const last = [...all].filter(([, { stage }]) => stage === "resting").at(-1);
  return last?.[1].plan.keeps ? last[0] : undefined;
};

/** Runs [run] once nothing is on its way: a page's deferred work, done mid-flight, stops it in sight. */
export const afterFlights = (run: () => void): void => {
  const busy = () =>
    [...all.values()].some(({ stage }) => stage === "loading" || stage === "flying");
  if (!busy()) return run();
  const stop = flights.subscribe(() => {
    if (busy()) return;
    stop();
    // The frame it lands in is still its own.
    requestAnimationFrame(run);
  });
};

let legs = 0;

const covers = new Map<string, (covered: boolean) => void>();
/**
 * Runs [run] once the copies of [key], on its way home, cover what they left: it can go, and only
 * then do they move. With false if they never will.
 */
export const onceCovered = (key: string, run: (covered: boolean) => void): void =>
  void covers.set(key, run);
/** False when nothing waited for it. */
const tellCovered = (key: string, covered: boolean): boolean => {
  const run = covers.get(key);
  covers.delete(key);
  run?.(covered);
  return run !== undefined;
};

/** [later]: whoever changes it tells of it, with what else changes in the same moment. */
const put = (key: string, flight: Flight | undefined, later = false): void => {
  const next = new Map(all);
  if (flight === undefined) {
    if (!next.delete(key)) return;
    tellCovered(key, false);
    flightOver(key);
  } else next.set(key, flight);
  let resting = [...next].filter(([, { stage }]) => stage === "resting");
  for (; resting.length > KEPT; resting = resting.slice(1)) next.delete(resting[0]![0]);
  all = next;
  if (!later) tell();
};

const measure = (at: FlightSpot): OverlayRect | undefined => {
  const place = typeof at === "function" ? at() : at;
  if (place == null) return undefined;
  const rect = "measureInWindow" in place ? measureRectNow(place) : place;
  return rect !== undefined && rect.right > rect.left && rect.bottom > rect.top ? rect : undefined;
};

/** Where a source is, while all of it shows: a copy of a cut one would appear whole over its list. */
const measureSource = ({ from }: FlightPart, plan: FlightPlan): OverlayRect | undefined => {
  const rect = measure(from.at);
  const { width, height } = Dimensions.get("window");
  const floor = height - (plan.underChrome ? chromeReach.get() : 0);
  // A layout's rounding may put an edge a hair outside.
  const shows =
    rect !== undefined &&
    rect.left >= -1 &&
    rect.top >= -1 &&
    rect.right <= width + 1 &&
    rect.bottom <= floor + 1;
  return shows ? rect : undefined;
};

/** A text on more than one line has no one line to travel as. */
const wraps = ({ draw }: FlightPart, { size, fixed }: FlightPlace, rect: OverlayRect): boolean =>
  "text" in draw &&
  size !== undefined &&
  rect.bottom - rect.top > 2 * size * (fixed ? 1 : Dimensions.get("window").fontScale);

/** Whether [part] has both its places, so a copy can take it. */
export const canCarry = (
  part: PartState,
): part is PartState & {
  fromRect: OverlayRect;
  toRect: OverlayRect;
  toNow: SharedValue<FlightGoal>;
} => part.fromRect !== undefined && part.toRect !== undefined && part.toNow !== undefined;

const mapParts = (
  flight: Flight,
  change: (part: PartState, name: string) => PartState,
): Flight["parts"] =>
  Object.fromEntries(
    Object.entries(flight.parts).map(([name, part]) => [name, change(part, name)]),
  );

const withTo = (part: PartState, rect: OverlayRect | undefined): PartState => ({
  ...part,
  toRect: rect,
  toNow: rect && makeMutable({ ...rect, opacity: part.to?.opacity ?? 1 }),
});

/** [movedAt]: when the UI thread set it moving, for the app log. */
const arrive = (key: string, leg: number, movedAt?: number): void => {
  const flight = flights.get().get(key);
  if (flight?.leg !== leg) return;
  flightMoved(key, movedAt);
  put(key, flight.towards === "from" ? undefined : { ...flight, stage: "resting" });
  flightOver(key);
  flight.plan.onEnd?.(flight.towards);
};

/** The copies cover what they left. The page gives it up in the frame they move in, or sooner. */
const covered = (key: string, leg: number, landed: number, coveredAt: number): void => {
  const flight = flights.get().get(key);
  if (flight?.leg !== leg) return;
  const at = performance.now();
  const released = tellCovered(key, true);
  scheduleOnUI(goOn, flight.progress, 0, flight.ms * landed, key, leg);
  if (released) flightReleased(key, true, coveredAt, at);
};

/** They already did, on the way out. */
const whole = (key: string, leg: number, foundAt: number): void => {
  if (flights.get().get(key)?.leg !== leg) return;
  const at = performance.now();
  if (tellCovered(key, true)) flightReleased(key, false, foundAt, at);
};

interface TakeOff {
  readonly now: () => OverlayRect;
  readonly tookOff: SharedValue<OverlayRect>;
}

const takeOffs = (parts: Flight["parts"]): TakeOff[] =>
  Object.values(parts).flatMap(({ from: { now }, tookOff }) =>
    now === undefined || tookOff === undefined ? [] : [{ now, tookOff }],
  );

/** Where the way back begins: where its lead landed, when that has dissolved into the page since. */
const leavesAt = ({ lead }: FlightPlan, parts: Flight["parts"]): number => {
  const part = lead === undefined ? undefined : parts[lead];
  return part?.dissolves ? (part.window?.[1] ?? 1) : 1;
};

const goOn = (
  progress: SharedValue<number>,
  goal: number,
  ms: number,
  key: string,
  leg: number,
): void => {
  "worklet";
  const movedAt = performance.now();
  progress.set(
    // Linear: each copy eases along its own path, so the way back is the same path reversed.
    onFlightClock(goal, ms, Easing.linear, (finished) => {
      if (finished) scheduleOnRN(arrive, key, leg, movedAt);
    }),
  );
};

/**
 * Moves [progress] on to [goal] from where it is, in the share of [ms] the rest of the way takes. One
 * going back from past where its lead [landed] first covers its end, in place, and waits there for
 * the page to have let go of it (`covered`).
 */
const advance = (
  progress: SharedValue<number>,
  goal: number,
  ms: number,
  key: string,
  leg: number,
  turned: SharedValue<number>,
  landed: number,
  sources: readonly TakeOff[],
): void => {
  "worklet";
  if (goal === 0) {
    turned.set(progress.get());
    if (progress.get() === 1) progress.set(Math.min(1, landed + COVERS_IN));
    const covering = Math.max(0, progress.get() - landed);
    if (landed < 1 && covering > 0) {
      progress.set(
        onFlightClock(landed, ms * covering, Easing.linear, (finished) => {
          if (finished) scheduleOnRN(covered, key, leg, landed, performance.now());
        }),
      );
      return;
    }
    scheduleOnRN(whole, key, leg, performance.now());
  }
  // Going out again it lands as it does the first time.
  else if (turned.get() === 1) turned.set(progress.get());
  else if (progress.get() === 0) for (const { now, tookOff } of sources) tookOff.set(now());
  goOn(progress, goal, ms * Math.abs(goal - progress.get()), key, leg);
};

const run = (key: string, flight: Flight): void => {
  if (flight.towards === "to") tellCovered(key, false);
  const flying: Flight = { ...flight, stage: "flying", leg: ++legs };
  put(key, flying);
  scheduleOnUI(
    advance,
    flying.progress,
    flying.towards === "to" ? 1 : 0,
    flying.ms,
    key,
    flying.leg,
    flying.turned,
    leavesAt(flying.plan, flying.parts),
    takeOffs(flying.parts),
  );
};

/** Whether the part [plan] can't do without can fly, and with [drawn] is on screen too. */
const hasLead = ({ lead }: FlightPlan, parts: Flight["parts"], drawn = false): boolean => {
  if (lead === undefined) return true;
  const part = parts[lead];
  return part !== undefined && canCarry(part) && (!drawn || part.drawn);
};

/**
 * [key] can't leave in time. A page then opens without it but keeps it as landed, so Back still flies
 * home by a picture that has loaded since; any other ends.
 */
export const giveUpFlight = (key: string): void => {
  const flight = flights.get().get(key);
  if (flight?.towards === "to") flightLeft(key, "gaveUp", performance.now());
  if (
    flight?.stage !== "loading" ||
    flight.towards === "from" ||
    flight.plan.lead === undefined ||
    !hasLead(flight.plan, flight.parts)
  ) {
    endFlight(key);
    return;
  }
  flight.progress.set(1);
  arrive(key, flight.leg);
};

/** Takes off once every copy that can fly is drawn, or [late] with those that are. */
const takeOff = (key: string, leg: number, late: boolean): void => {
  const flight = flights.get().get(key);
  if (flight?.stage !== "loading" || flight.leg !== leg) return;
  const led = hasLead(flight.plan, flight.parts, late);
  if (late && !led) {
    giveUpFlight(key);
    return;
  }
  if (!led || (!late && Object.values(flight.parts).some((part) => canCarry(part) && !part.drawn)))
    return;
  const at = performance.now();
  run(key, {
    ...flight,
    parts: mapParts(flight, (part) => (part.drawn ? part : { ...part, toNow: undefined })),
  });
  if (flight.towards === "to") {
    const without = Object.entries(flight.parts).flatMap(([name, part]) =>
      canCarry(part) && part.drawn ? [] : [name],
    );
    flightLeft(key, late ? "late" : "allDrawn", at, without);
  }
};

/** Whether the lead of [plan] was in sight where it [last] was: past it there are only rows. */
const leadInSight = ({ lead }: FlightPlan, last: ReadonlyMap<string, OverlayRect | undefined>) => {
  if (lead === undefined) return true;
  const rect = last.get(lead);
  const { width, height } = Dimensions.get("window");
  return rect !== undefined && inWindow(rect, width, height);
};

/** Whether every part of [plan] says itself where it goes: no other screen has to come for it. */
const staysOnScreen = ({ parts }: FlightPlan): boolean =>
  Object.values(parts).every(({ to }) => to !== undefined);

/** After the commit under way, in which the other ends of a page land too: one render for them all. */
const takeOffSoon = (key: string, leg: number): void =>
  queueMicrotask(() => {
    takeOff(key, leg, false);
    tell();
  });

const load = (key: string, flight: Flight, later = false): void => {
  const leg = ++legs;
  put(key, { ...flight, stage: "loading", leg, trip: flight.trip + 1 }, later);
  takeOffSoon(key, leg);
  const leaveWithin = (ms: number) =>
    // A busy phone may owe this thread the news of a copy already drawn: that is heard first.
    setTimeout(() => setTimeout(() => takeOff(key, leg, true), 0), ms);
  if (staysOnScreen(flight.plan)) leaveWithin(DRAW_IN_PLACE_WITHIN_MS);
  else if (flight.towards === "from") leaveWithin(DRAW_WITHIN_MS);
  else onceMounted(() => leaveWithin(DRAW_WITHIN_MS));
};

/** Sends the parts of [plan] on their way. Call it as the tap happens, before the push. */
export const startFlight = (key: string, plan: FlightPlan): void => {
  const tappedAt = performance.now();
  if (motionDuration(1) === 0) {
    put(key, undefined);
    return;
  }
  const known = flights.get().get(key);
  if (known?.stage === "flying") {
    if (known.towards === "from")
      run(key, { ...known, plan: { ...known.plan, onEnd: plan.onEnd }, towards: "to" });
    return;
  }
  const flight: Flight = {
    plan,
    born: ++legs,
    ms: motionDuration(plan.ms ?? MOTION_MS.artworkSwap),
    progress: makeMutable(0),
    turned: makeMutable(0),
    shown: makeMutable(1),
    stage: "waiting",
    towards: "to",
    leg: ++legs,
    trip: 0,
    parts: Object.fromEntries(
      Object.entries(plan.parts).map(([name, part]) => {
        const fromRect = measureSource(part, plan);
        const state: PartState = {
          ...part,
          fromRect,
          toRect: undefined,
          toNow: undefined,
          tookOff: part.from.now && fromRect && makeMutable(fromRect),
          drawn: false,
        };
        return [name, withTo(state, part.to && measure(part.to.at))];
      }),
    ),
  };
  // Started again, it counts as the last one.
  put(key, undefined);
  if (Object.values(plan.parts).some(({ to }) => to !== undefined)) {
    load(key, flight);
    return;
  }
  if (plan.page !== undefined) flightTapped(key, plan.page, tappedAt);
  put(key, flight);
  setTimeout(() => dropWaiting(key, flight.leg), plan.landWithin ?? LAND_WITHIN_MS);
};

/** Forgets a flight whose destination didn't come: that of [leg], or whichever waits. */
export const dropWaiting = (key: string, leg?: number): void => {
  const flight = flights.get().get(key);
  if (flight?.stage !== "waiting" || (leg !== undefined && leg !== flight.leg)) return;
  flightLeft(key, "gaveUp", performance.now());
  put(key, undefined);
};

/** The destination of [name] is laid out at [to] (`FlightEnd`). */
export const landFlight = (key: string, name: string, to: FlightPlace): void => {
  const flight = flights.get().get(key);
  const part = flight?.parts[name];
  if (flight === undefined || part === undefined) return;
  const measured = measure(to.at);
  const rect = measured && wraps(part, to, measured) ? undefined : measured;
  const place = (next: PartState): Flight => ({
    ...flight,
    parts: { ...flight.parts, [name]: next },
  });
  if (flight.stage === "waiting") {
    if (rect !== undefined) {
      flightLanded(key);
      load(key, place(withTo({ ...part, to }, rect)), true);
    }
    // Refused: nothing on the page waits for it, unless another end lands in this same commit.
    else if (measured !== undefined) queueMicrotask(() => dropWaiting(key, flight.leg));
    return;
  }
  // Put back out of sight, on a page scrolled past it: Back asks this one where it is by then.
  if (flight.stage === "resting" && measured === undefined) put(key, place({ ...part, to }), true);
  if (flight.towards === "from" || rect === undefined) return;
  if (flight.stage === "loading") {
    put(key, place(withTo({ ...part, to }, rect)), true);
    takeOffSoon(key, flight.leg);
    return;
  }
  const known = part.toRect;
  if (flight.stage === "flying" && part.toNow !== undefined && known !== undefined) {
    const opacity = to.opacity ?? 1;
    const moved =
      opacity !== (part.to?.opacity ?? 1) ||
      known.left !== rect.left ||
      known.top !== rect.top ||
      known.right !== rect.right ||
      known.bottom !== rect.bottom;
    if (moved) scheduleOnUI(retarget, part.toNow, { ...rect, opacity }, flight.progress, flight.ms);
  }
  put(key, place({ ...part, to, toRect: rect }));
};

const retarget = (
  toNow: SharedValue<FlightGoal>,
  rect: FlightGoal,
  progress: SharedValue<number>,
  ms: number,
): void => {
  "worklet";
  toNow.set(onFlightClock({ ...rect }, ms * (1 - progress.get()), Easing.inOut(Easing.quad)));
};

/** The copy of [name] is on screen (`FlightLayer`), or ready to be, while it waits to know where to. */
export const flightDrawn = (key: string, name: string): void => {
  const flight = flights.get().get(key);
  const part = flight?.parts[name];
  if (flight === undefined || part === undefined || part.drawn) return;
  if (flight.stage === "flying") return;
  if (loads(part.draw)) flightImageHeard(key, name);
  // Nothing shows it: only the takeoff it may bring is told.
  put(key, { ...flight, parts: { ...flight.parts, [name]: { ...part, drawn: true } } }, true);
  takeOff(key, flight.leg, false);
};

/** The copy of [name] was unmounted: on the way back it has to load again. */
export const flightUndrawn = (key: string, name: string): void => {
  const flight = flights.get().get(key);
  const part = flight?.parts[name];
  if (flight?.stage !== "resting" || !part?.drawn) return;
  put(key, { ...flight, parts: { ...flight.parts, [name]: { ...part, drawn: false } } });
};

/**
 * Sends it back the way it came, from wherever it is: Back, Undo, a card closing. False when
 * nothing will fly, and what called it closes as it does without a flight. [draws] is what its
 * parts show by now, when that changed since it landed (the next song's cover).
 */
export const returnFlight = (
  key: string,
  draws?: Readonly<Record<string, FlightDrawing>>,
): boolean => {
  const flight = flights.get().get(key);
  if (flight === undefined) return false;
  if (flight.towards === "from") return true;
  const { page } = flight.plan;
  if (flight.stage === "flying") {
    if (page !== undefined) flightReturns(key, page);
    run(key, { ...flight, towards: "from" });
    return true;
  }
  const ready = keptFlight(flights.get()) === key;
  const home = mapParts(flight, (part, name) => ({
    ...withTo(part, (part.to && measure(part.to.at)) ?? part.toRect),
    draw: draws?.[name] ?? part.draw,
    fromRect: part.outward ? undefined : measureSource(part, flight.plan),
    drawn: ready && part.drawn && draws?.[name] === undefined,
  }));
  if (
    flight.stage !== "resting" ||
    motionDuration(1) === 0 ||
    !Object.values(home).some(canCarry) ||
    !hasLead(flight.plan, home)
  ) {
    put(key, undefined);
    return false;
  }
  if (page !== undefined) flightReturns(key, page);
  load(key, { ...flight, towards: "from", parts: home });
  return true;
};

/**
 * Its destination is unmounting: read where it was while it still can be, then fly home. [pageStays]:
 * whether the page it is on stays open, asked once the commit under way is done.
 */
export const leaveFlight = (key: string, pageStays: () => boolean = () => false): void => {
  const flight = flights.get().get(key);
  if (flight === undefined) return;
  const last = new Map(
    Object.entries(flight.parts).map(([name, { to }]) => [name, to && measure(to.at)]),
  );
  // After the commit under way, which may be the one that shows the source again.
  queueMicrotask(() => {
    const now = flights.get().get(key);
    if (now === undefined || now.towards === "from") return;
    // Its page only drew that place anew, with what it read since: the flight stays with it.
    const drawnAnew = ([name, { to }]: [string, PartState]) =>
      to !== undefined && to !== flight.parts[name]?.to;
    if (Object.entries(now.parts).some(drawnAnew)) return;
    if (now.plan.opensPage && pageStays()) {
      const lands = Object.values(now.parts).some(({ to }) => to && measure(to.at));
      if (now.stage !== "resting" && !lands) endFlight(key);
      return;
    }
    if (now.plan.opensPage && now.stage === "resting" && !leadInSight(now.plan, last)) {
      endFlight(key);
      return;
    }
    put(key, {
      ...now,
      parts: mapParts(now, (part, name) => {
        const rect = last.get(name);
        return rect && part.to ? { ...part, toRect: rect, to: { ...part.to, at: rect } } : part;
      }),
    });
    returnFlight(key);
  });
};

/**
 * Its destination is scrolled or covered by another page: what is still on its way there is there at
 * once. One whose page is leaving instead turns round, which its ends ask for in the same commit.
 */
export const settleFlight = (key: string): void =>
  queueMicrotask(() => {
    if (flights.get().get(key)?.towards === "to") endFlight(key);
  });

/** Takes its copies away at once and forgets it. */
export const endFlight = (key: string): void => put(key, undefined);

/** The flights on their way back from the page they opened. */
const homebound = (): string[] =>
  [...all].flatMap(([key, { plan, towards }]) =>
    plan.opensPage && towards === "from" ? [key] : [],
  );

/** The screen they fly home to is gone from sight in the commit under way: so are they. */
export const endFlightsHome = (): void => {
  const keys = homebound();
  queueMicrotask(() => keys.forEach(endFlight));
};

/** As long as Android takes to close a page (`PageLeave.kt`). */
const PAGE_LEAVES_MS = 160;

const fadeAway = (shown: SharedValue<number>, key: string): void => {
  "worklet";
  shown.set(
    onFlightClock(0, PAGE_LEAVES_MS, Easing.inOut(Easing.quad), (finished) => {
      if (finished) scheduleOnRN(endFlight, key);
    }),
  );
};

/** The page they fly home to is closing, and fades: they fade with it, still on their way. */
export const fadeFlightsHome = (): void => {
  for (const key of homebound()) scheduleOnUI(fadeAway, all.get(key)!.shown, key);
};

/** How an end of [name] shows now: itself, away while its copy flies, or fading in without one. */
export const endLook = (
  flight: Flight | undefined,
  name: string,
  end: "from" | "to",
): "here" | "away" | "fading" => {
  const part = flight?.parts[name];
  if (flight === undefined || part === undefined) return "here";
  if (flight.stage === "flying") {
    if (canCarry(part)) return "away";
    return end === "to" ? "fading" : "here";
  }
  // The end it leaves stays until the copy covers it; the one it goes to never shows early.
  if (flight.stage === "loading" && flight.towards === end)
    return end === "from" && part.fromRect === undefined ? "here" : "away";
  return "here";
};
