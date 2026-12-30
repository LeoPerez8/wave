import { followArtistKey, type FollowShow } from "./followedArtists.ts";
import { exactParams } from "./proxyParams.ts";
import { isRecord } from "./storedJson.ts";

export const showsPath = (artist: string, country: string): string =>
  `/v1/shows?artist=${encodeURIComponent(artist)}&countryCode=${encodeURIComponent(country)}`;

export const showsParams = (params: URLSearchParams) => {
  const [artist, countryCode] = exactParams(params, ["artist", "countryCode"]) ?? [];
  if (!artist?.trim() || artist.length > 500 || !countryCode || !/^[A-Z]{2}$/.test(countryCode))
    return null;
  return { artist, countryCode };
};

const providers = ["bandsintown", "songkick", "eventim"];
export const showProvider = (id: string): string =>
  providers.find((p) => id.startsWith(p + ":")) ?? "ticketmaster";
const text = (v: unknown): v is string => typeof v === "string" && v.trim() !== "";
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [v]);
const ticket = (v: unknown): v is string => {
  if (!text(v) || !/^https:\/\/[^/\\\s]/i.test(v) || /[\s\\]/.test(v)) return false;
  try {
    const url = new URL(v);
    return url.hostname !== "" && !url.username && !url.password;
  } catch {
    return false;
  }
};
const date = (v: unknown): v is string => {
  if (
    !text(v) ||
    !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?)?$/.test(v) ||
    !Number.isFinite(Date.parse(v))
  )
    return false;
  const day = v.slice(0, 10);
  return new Date(day).toISOString().startsWith(day);
};
const valid = (v: unknown): v is FollowShow =>
  isRecord(v) &&
  text(v.id) &&
  text(v.artistKey) &&
  text(v.country) &&
  /^[A-Z]{2}$/.test(v.country) &&
  text(v.city) &&
  text(v.venue) &&
  date(v.startsAt) &&
  (v.venueStart === undefined || date(v.venueStart)) &&
  ticket(v.ticketUrl);
export const showsResponse = (
  value: unknown,
  artistKey: string,
): { shows: FollowShow[]; failed: string[] } | null => {
  if (
    !isRecord(value) ||
    !Array.isArray(value.failed) ||
    !value.failed.every((p: unknown) => text(p) && providers.includes(p)) ||
    !Array.isArray(value.shows) ||
    !value.shows.every(valid)
  )
    return null;
  return { shows: value.shows.map((s) => ({ ...s, artistKey })), failed: value.failed };
};

const matchesCountry = (value: unknown, code: string, name?: string) =>
  text(value) &&
  [
    code,
    name,
    ...(code === "BR"
      ? ["Brazil", "Brasil"]
      : code === "US"
        ? ["USA", "United States"]
        : code === "GB"
          ? ["UK", "United Kingdom"]
          : []),
  ].some((n) => n?.toLowerCase() === value.trim().toLowerCase());

const show = (
  provider: string,
  id: unknown,
  artist: string,
  country: string,
  startsAt: unknown,
  city: unknown,
  venue: unknown,
  ticketUrl: unknown,
): FollowShow[] => {
  if (!text(id) && !Number.isSafeInteger(id)) return [];
  const row = {
    id: provider + ":" + String(id),
    artistKey: followArtistKey(artist),
    country,
    startsAt: text(startsAt) && startsAt.length === 10 ? startsAt + "T23:59:59" : startsAt,
    city,
    venue,
    ticketUrl,
  };
  return valid(row) ? [row] : [];
};
const matches = (name: unknown, artist: string) =>
  text(name) && followArtistKey(name) === followArtistKey(artist);
const offerUrl = (offers: unknown) =>
  list(offers)
    .filter(isRecord)
    .map((o) => o.url)
    .find(ticket);
export const bandsintownShows = (
  value: unknown,
  artist: string,
  country: string,
  countryName?: string,
): FollowShow[] | null => {
  if (!Array.isArray(value)) return null;
  return value.flatMap((e: unknown) => {
    if (
      !isRecord(e) ||
      !isRecord(e.venue) ||
      e.cancelled === true ||
      ["cancelled", "postponed", "canceled"].includes(String(e.status))
    )
      return [];
    const v = e.venue;
    if (!matchesCountry(v.country_code ?? v.country, country, countryName)) return [];
    if (
      Array.isArray(e.lineup) &&
      e.lineup.length &&
      !e.lineup.some((n: unknown) => matches(n, artist))
    )
      return [];
    return show(
      "bandsintown",
      e.id,
      artist,
      country,
      e.datetime,
      v.city,
      v.name,
      offerUrl(e.offers) ?? e.url,
    );
  });
};

const songkickResults = (value: unknown, key: string): unknown[] | null => {
  if (!isRecord(value) || !isRecord(value.resultsPage)) return null;
  const page = value.resultsPage;
  if (page.status !== "ok" || !isRecord(page.results)) return null;
  const rows = page.results[key];
  return Array.isArray(rows) ? rows : page.totalEntries === 0 ? [] : null;
};
/** No matching artist is a successful empty calendar. A broken search must keep the saved calendar. */
export const songkickArtistId = (value: unknown, artist: string): string | null => {
  const rows = songkickResults(value, "artist");
  if (!rows) throw new Error("Invalid Songkick search");
  const match = rows.find((a) => isRecord(a) && matches(a.displayName, artist));
  if (!isRecord(match)) return null;
  if (!/^\d+$/.test(String(match.id))) throw new Error("Invalid Songkick artist");
  return String(match.id);
};
export const songkickShows = (
  value: unknown,
  artist: string,
  country: string,
  countryName?: string,
): FollowShow[] | null =>
  songkickResults(value, "event")?.flatMap((e) => {
    if (
      !isRecord(e) ||
      !isRecord(e.venue) ||
      !isRecord(e.start) ||
      (e.status !== undefined && e.status !== "ok")
    )
      return [];
    const metro = e.venue.metroArea;
    if (
      !isRecord(metro) ||
      !isRecord(metro.country) ||
      !matchesCountry(metro.country.displayName, country, countryName)
    )
      return [];
    const city =
      isRecord(e.location) && text(e.location.city)
        ? e.location.city.split(",")[0]
        : metro.displayName;
    const start =
      e.start.datetime ??
      (text(e.start.time) ? String(e.start.date) + "T" + e.start.time : e.start.date);
    return show("songkick", e.id, artist, country, start, city, e.venue.displayName, e.uri);
  }) ?? null;

/** Only the authorized artist page's structured listings, never links from its navigation. */
export const eventimShows = (
  html: string,
  artist: string,
  country: string,
): FollowShow[] | null => {
  if (country !== "BR") return [];
  const pending: unknown[] = [];
  for (const match of html.matchAll(
    /<script\b[^>]*\btype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi,
  )) {
    try {
      pending.push(JSON.parse(match[1]!));
    } catch {
      continue;
    }
  }
  let found = false;
  const shows: FollowShow[] = [];
  while (pending.length) {
    const node = pending.pop();
    if (Array.isArray(node)) {
      for (const item of node) pending.push(item);
      continue;
    }
    if (!isRecord(node)) continue;
    for (const key of ["@graph", "itemListElement", "item", "mainEntity", "event", "subEvent"])
      if (node[key]) pending.push(node[key]);
    if (
      node["@type"] === "ItemList" &&
      Array.isArray(node.itemListElement) &&
      node.itemListElement.length === 0
    )
      found = true;
    if (!list(node["@type"]).some((t) => t === "MusicEvent" || t === "Event")) continue;
    found = true;
    if (/Event(Cancelled|Postponed)$/.test(String(node.eventStatus))) continue;
    if (
      node.performer &&
      !list(node.performer).some((p) => matches(isRecord(p) ? p.name : p, artist))
    )
      continue;
    const v = node.location;
    if (!isRecord(v) || !isRecord(v.address)) continue;
    const c = v.address.addressCountry;
    if (!matchesCountry(isRecord(c) ? c.name : c, country)) continue;
    const url = offerUrl(node.offers) ?? node.url;
    if (!ticket(url)) continue;
    const id = new URL(url).pathname + ":" + String(node.startDate);
    shows.push(
      ...show(
        "eventim",
        id,
        artist,
        country,
        node.startDate,
        v.address.addressLocality,
        v.name,
        url,
      ),
    );
  }
  return found ? shows : null;
};

/** Prefer the first provider for a session. Match UTC against a known instant,
 * and a local clock against an offset time at the same venue. A date without
 * a time adds no ticket when a timed listing already covers that day. */
export const mergeShows = (
  shows: readonly FollowShow[],
  country: string,
  now: number,
): FollowShow[] => {
  const rows = shows
    .filter((s) => s.country === country && Date.parse(s.startsAt) > now && ticket(s.ticketUrl))
    .map((show) => {
      const place = JSON.stringify([
        show.artistKey,
        followArtistKey(show.city),
        followArtistKey(show.venue),
      ]);
      const time = show.startsAt;
      const wall = (show.venueStart ?? time).replace(/(?:Z|[+-]\d\d:?\d\d)$/, "");
      return {
        show,
        day: place + wall.slice(0, 10),
        hasZone: /(?:Z|[+-]\d\d:?\d\d)$/.test(time),
        instant: place + Date.parse(time),
        local: place + (wall.length === 16 ? wall + ":00" : wall.slice(0, 19)),
        unknown: time.endsWith("T23:59:59"),
      };
    });
  const zoned = rows.filter(
    (r) => r.hasZone && (r.show.venueStart !== undefined || !r.show.startsAt.endsWith("Z")),
  );
  const offsets = new Map(zoned.map((r) => [r.local, r.instant]));
  const venueDays = new Map(zoned.map((r) => [r.instant, r.day]));
  const timed = new Set(
    rows.filter((r) => !r.unknown).map((r) => venueDays.get(r.instant) ?? r.day),
  );
  const seen = new Set<string>();
  return rows.flatMap((r) => {
    if (r.unknown && timed.has(r.day)) return [];
    const key = r.hasZone ? r.instant : (offsets.get(r.local) ?? r.local);
    if (seen.has(key)) return [];
    seen.add(key);
    return [r.show];
  });
};
