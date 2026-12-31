import { makeExternalStore } from "@wave/client/externalStore";
import { useLocalSearchParams } from "expo-router";
import { useSyncExternalStore } from "react";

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
 *
 * A link that finds its page already open under Now Playing pushes nothing: `landOnOpenPage` gives
 * that page the flight, which it hears of by naming itself (`usePageFlight("album:12")`).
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
  return `${query}${query === "" ? "?" : "&"}${PARAM}=${encodeURIComponent(key)}`;
};

const landing = makeExternalStore<{ readonly page: string; readonly key: string } | undefined>(
  undefined,
);

/** Sends the flight that waits for [subject] to [page], open already. */
export const landOnOpenPage = (subject: string, page: string): void => {
  const key = take(subject);
  if (key !== undefined) landing.set({ page, key });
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

/** Whether a flight opened [route]: its own page, or the first one of the stack it holds. */
export const openedByFlight = (route: { readonly params?: object | undefined }): boolean => {
  const params = route.params as { flight?: unknown; params?: object } | undefined;
  if (params === undefined) return false;
  return params.flight !== undefined || openedByFlight(params);
};
