import { useLocalSearchParams } from "expo-router";

import { endFlight, flights, startFlight, type FlightPlan } from "./flight";

/**
 * A flight from a list to the page its tap opens. The route carries the flight's key, so the page
 * finds its own whatever else is open, and its stack fades the list away instead of sliding.
 *
 *   // The tap, before the push. Undefined when nothing will fly: the page opens as it always does.
 *   startPageFlight("artist:12", { ms, parts: { portrait: … } }, "portrait");
 *   // What builds the href, in the same tap.
 *   router.push(`/library/artist/12${withFlight("", "artist:12")}`);
 *   // The page.
 *   const flight = usePageFlight();
 *   <FlightEnd flight={flight} part="portrait">…</FlightEnd>
 */

/** The route param that names a page's flight. */
const PARAM = "flight";

let count = 0;
let opening: { readonly subject: string; readonly key: string } | undefined;

/** Starts the flight of [subject] ("artist:12"), unless its [lead] part has no place to leave from. */
export const startPageFlight = (
  subject: string,
  plan: FlightPlan,
  lead: string,
): string | undefined => {
  const key = `page:${++count}`;
  opening = undefined;
  startFlight(key, plan);
  if (flights.get().get(key)?.parts[lead]?.fromRect === undefined) {
    endFlight(key);
    return undefined;
  }
  opening = { subject, key };
  return key;
};

/** [query] with the flight that waits for the page of [subject], if one does. Taken once. */
export const withFlight = (query: string, subject: string): string => {
  if (opening?.subject !== subject) return query;
  const { key } = opening;
  opening = undefined;
  if (flights.get().get(key)?.stage !== "waiting") return query;
  return `${query}${query === "" ? "?" : "&"}${PARAM}=${encodeURIComponent(key)}`;
};

/** The flight that opened this page; "" when none did. */
export const usePageFlight = (): string => useLocalSearchParams<{ flight?: string }>().flight ?? "";

/** Whether a flight opened [route]: its own page, or the first one of the stack it holds. */
export const openedByFlight = (route: { readonly params?: object | undefined }): boolean => {
  const params = route.params as { flight?: unknown; params?: object } | undefined;
  if (params === undefined) return false;
  return params.flight !== undefined || openedByFlight(params);
};
