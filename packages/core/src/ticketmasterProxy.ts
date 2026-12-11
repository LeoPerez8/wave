/**
 * Ticketmaster through Wave's sync service (docs/spec.md, "Followed
 * artists"): a show check asks the service's fixed Ticketmaster routes, and
 * the service asks Ticketmaster Discovery with its own key. These are the
 * only requests the routes take: an artist's attraction search and its
 * events in one country, each as the show check used to ask Ticketmaster.
 */

import { exactParams } from "./proxyParams.ts";

/**
 * How many attractions a search asks for. The artist's own attraction is the one whose name is
 * the artist's (`ticketmasterAttraction`), which Ticketmaster ranks first; a longer list only
 * costs the service CPU to pass on (#2070).
 */
export const TICKETMASTER_ATTRACTIONS_SIZE = 20;

/** How many of an artist's next shows in a country are asked for, soonest first. */
export const TICKETMASTER_EVENTS_SIZE = 30;

/** The longest artist name the service searches, in characters. */
export const TICKETMASTER_KEYWORD_MAX_LENGTH = 500;

/** The service's attraction search for the artist [name]. */
export const ticketmasterAttractionsPath = (name: string): string =>
  `/v1/ticketmaster/attractions?keyword=${encodeURIComponent(name)}`;

/** The service's events of attraction [attractionId] in [country] (an ISO 3166 code). */
export const ticketmasterEventsPath = (attractionId: string, country: string): string =>
  `/v1/ticketmaster/events?attractionId=${encodeURIComponent(attractionId)}&countryCode=${encodeURIComponent(country)}`;

/** [params] as a query, each value as `encodeURIComponent` writes it. */
const query = (params: readonly (readonly [string, string])[]): string =>
  params.map(([name, value]) => `${name}=${encodeURIComponent(value)}`).join("&");

/**
 * The Ticketmaster request the service makes for a phone's [pathname] and
 * [params] (a `ticketmasterAttractionsPath` or `ticketmasterEventsPath`
 * request), without the key the service adds; null for any other path, a
 * parameter missing, repeated or extra, an empty or overlong name, an
 * attraction id that isn't plain letters, digits, `_` or `-`, or a country
 * that isn't two capital letters.
 */
export const ticketmasterUpstreamUrl = (
  pathname: string,
  params: URLSearchParams,
): string | null => {
  switch (pathname) {
    case "/v1/ticketmaster/attractions": {
      const [keyword] = exactParams(params, ["keyword"]) ?? [];
      if (
        keyword === undefined ||
        keyword.trim() === "" ||
        keyword.length > TICKETMASTER_KEYWORD_MAX_LENGTH
      )
        return null;
      return `https://app.ticketmaster.com/discovery/v2/attractions.json?${query([
        ["keyword", keyword],
        ["classificationName", "music"],
        ["size", String(TICKETMASTER_ATTRACTIONS_SIZE)],
      ])}`;
    }
    case "/v1/ticketmaster/events": {
      const [attractionId, country] = exactParams(params, ["attractionId", "countryCode"]) ?? [];
      if (attractionId === undefined || !/^[A-Za-z0-9_-]{1,64}$/.test(attractionId)) return null;
      if (country === undefined || !/^[A-Z]{2}$/.test(country)) return null;
      return `https://app.ticketmaster.com/discovery/v2/events.json?${query([
        ["attractionId", attractionId],
        ["countryCode", country],
        ["sort", "date,asc"],
        ["size", String(TICKETMASTER_EVENTS_SIZE)],
      ])}`;
    }
    default:
      return null;
  }
};
