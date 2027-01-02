import { makeExternalStore } from "@wave/client/externalStore";
import { flightPage } from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useSyncExternalStore } from "react";

import { dropWaiting, endFlight, flights, startFlight, type FlightPlan } from "./flight";

/**
 * A flight from a list to the page its tap opens. The route carries the flight's key, so the page
 * finds its own whatever else is open, and fades in on the flight's clock
 * (`PageArrival`). Without the [lead] part on its way nothing else flies.
 *
 *   // The tap, before the push. Undefined when nothing will fly: the page opens as it always does.
 *   startPageFlight("artist:12", { ms, parts: { portrait: … } }, "portrait");
 *   // What builds the href, in the same tap.
 *   router.push(`/library/artist/12${withFlight("", "artist:12")}`);
 *   // The page.
 *   const flight = usePageFlight();
 *   <FlightEnd flight={flight} part="portrait">…</FlightEnd>
 *
 * A link that finds its page already open under Now Playing pushes nothing: `landOnOpenPage` gives
 * that page the flight, which it hears of by naming itself (`usePageFlight("album:12")`).
 */

/** The route param that names a page's flight. */
const PARAM = "flight";
const flightParam = (key: string): string => `${PARAM}=${encodeURIComponent(key)}`;

/**
 * How long a page may take to mount: the list it leaves just stays until then. Once mounted, the page
 * gives its flight far less (`PageArrival`).
 */
const MOUNTS_WITHIN_MS = 1500;
/** A page open already lands it at once or not at all. */
const LANDS_WITHIN_MS = 400;

let count = 0;
/** The flight the last push named. */
let pushed: string | undefined;
let opening: { readonly subject: string; readonly key: string } | undefined;

/** Starts the flight of [subject] ("artist:12"), unless its [lead] part has no place to leave from. */
export const startPageFlight = (
  subject: string,
  plan: FlightPlan,
  lead: string,
): string | undefined => {
  if (opensUnseen()) return undefined;
  const key = `page:${++count}`;
  opening = undefined;
  startFlight(key, {
    ...plan,
    lead,
    opensPage: true,
    page: flightPage(subject),
    landWithin: MOUNTS_WITHIN_MS,
  });
  if (flights.get().get(key)?.parts[lead]?.fromRect === undefined) {
    endFlight(key);
    return undefined;
  }
  opening = { subject, key };
  return key;
};

/**
 * Whether the page last pushed with a flight is still unseen, unless [href] is that page's. A tap
 * made meanwhile (a busy phone hears it late) opens nothing: Android would let go of the list under
 * both.
 */
export const opensUnseen = (href = ""): boolean => {
  if (pushed === undefined || href.includes(flightParam(pushed))) return false;
  const flight = flights.get().get(pushed);
  return flight?.towards === "to" && (flight.stage === "waiting" || flight.stage === "loading");
};

/** The flight that waits for the page of [subject]. Taken once. */
const take = (subject: string): string | undefined => {
  if (opening?.subject !== subject) return undefined;
  const { key } = opening;
  opening = undefined;
  return flights.get().get(key)?.stage === "waiting" ? key : undefined;
};

/** [query] with the flight that waits for the page of [subject], if one does. Taken once. */
export const withFlight = (query: string, subject: string): string => {
  const key = take(subject);
  if (key === undefined) return query;
  pushed = key;
  return `${query}${query === "" ? "?" : "&"}${flightParam(key)}`;
};

const landing = makeExternalStore<{ readonly page: string; readonly key: string } | undefined>(
  undefined,
);

/** Sends the flight that waits for [subject] to [page], open already. */
export const landOnOpenPage = (subject: string, page: string): void => {
  const key = take(subject);
  if (key === undefined) return;
  landing.set({ page, key });
  setTimeout(() => dropWaiting(key), LANDS_WITHIN_MS);
};

/** The flight that opened this page, or the last one that came to it as [page]; "" with none. */
export const usePageFlight = (page?: string): string => {
  const opened = useLocalSearchParams<{ flight?: string }>().flight ?? "";
  const landed = useSyncExternalStore(landing.subscribe, () => {
    const last = landing.get();
    return page !== undefined && last?.page === page ? last.key : "";
  });
  return landed || opened;
};

export interface PageRoute {
  readonly key?: string | undefined;
  readonly name?: string | undefined;
  readonly params?: object | undefined;
}

/** The screen that brings a stack of its own over the tabs: a page opened from one arrives with it. */
const STACK = "library";

const STACKS_KEPT = 16;
/** The flight that opened each stack, by its route's key; undefined for one opened without. */
const stacks = new Map<string, string | undefined>();

/**
 * The flight that opened stack [route]. Its params don't have it (expo-router gives it only its
 * page's id), so the first look at it, in the push itself, notes the one just pushed.
 */
const stackFlight = (key: string): string | undefined => {
  if (!stacks.has(key)) {
    const [oldest] = stacks.keys();
    if (oldest !== undefined && stacks.size >= STACKS_KEPT) stacks.delete(oldest);
    const waits = pushed !== undefined && flights.get().get(pushed)?.stage === "waiting";
    stacks.set(key, waits ? pushed : undefined);
  }
  return stacks.get(key);
};

/** The flight [route] arrives with. A page that came with its stack has none: the stack's screen does. */
export const flightOf = ({ key, name, params }: PageRoute): string | undefined => {
  if (name === STACK && key !== undefined) return stackFlight(key);
  const flight = (params as { flight?: string } | undefined)?.flight;
  return flight === undefined || [...stacks.values()].includes(flight) ? undefined : flight;
};

export const openedByFlight = (route: PageRoute): boolean => flightOf(route) !== undefined;

/**
 * How a screen that fades in arrives: its ground and content come in over the screen it covers,
 * which stays whole under them. Android only keeps that one there (`PageHold`, in the
 * react-native-screens patch) and fades the closing page off it (`PageLeave`), unless nothing
 * flies home (`closePageWith`).
 */
export const FADES_IN = {
  animation: "fade",
  contentStyle: { backgroundColor: "transparent" },
} as const;
