import {
  bandsintownShows,
  eventimShows,
  followArtistKey,
  showsResponse,
  songkickArtistId,
  songkickShows,
  type FollowShow,
} from "@wave/core";
import {
  type Upstream,
  type UpstreamRequest,
  askUpstream,
  cachedAnswer,
  keepAnswer,
} from "./proxy.ts";
import type { Client } from "./turso.ts";
import { weeklyLink } from "./weeklyLink.ts";

export interface ShowSecrets {
  readonly BANDSINTOWN_APP_ID?: string;
  readonly SONGKICK_API_KEY?: string;
  readonly EVENTIM_BR_ARTISTS?: string;
  readonly SHOW_LIMITS?: string;
}

interface LookupOptions {
  readonly db: Client;
  readonly upstream: Upstream;
  readonly now: () => number;
  readonly wait: (ms: number) => Promise<void>;
  readonly origin: string;
  readonly artist: string;
  readonly countryCode: string;
}

interface Lookup extends LookupOptions {
  readonly deadline: number;
}

interface Budget {
  readonly perDay: number;
  readonly spacingMs: number;
  readonly ttlSeconds: number;
}

interface Source extends Budget {
  readonly name: string;
  readonly read: (lookup: Lookup, source: Source) => Promise<FollowShow[]>;
}

const MAX_WAIT_MS = 5000;
// Leave room for authentication and delivery within the phone's 20-second timeout.
const LOOKUP_MS = 15000;

const remaining = ({ deadline, now }: Lookup) => {
  const ms = deadline - now();
  if (ms <= 0) throw new Error("Show lookup timed out");
  return ms;
};

const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const settings = (text?: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(text ?? "{}");
    if (object(value)) return value;
  } catch {
    // A missing or invalid grant disables access.
  }
  return {};
};

const integer = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isSafeInteger(v) && v >= min && v <= max;

const budget = (value: unknown): Budget | null => {
  if (!object(value)) return null;
  const { perDay, spacingMs, ttlSeconds } = value;
  if (
    !integer(perDay, 1, 1000) ||
    !integer(spacingMs, 1000, 86400000) ||
    !integer(ttlSeconds, 0, 43200)
  )
    return null;
  return { perDay, spacingMs, ttlSeconds };
};

// Reserve one outbound call atomically, across every account and isolate.
// The lease also covers a slow response, so another call cannot race a 429.
const reserve = async (lookup: Lookup, source: Source): Promise<number> => {
  const { db, now, wait } = lookup;
  for (let attempt = 0; attempt < 2; attempt++) {
    remaining(lookup);
    const at = now();
    const day = Math.floor(at / 86400000);
    const lease = at + Math.max(source.spacingMs, 30000);
    const result = await db.execute({
      sql: `INSERT INTO show_budgets (source, day, count, next_at) VALUES (?, ?, 1, ?)
        ON CONFLICT(source) DO UPDATE SET
          count=CASE WHEN day=excluded.day THEN count+1 ELSE 1 END,
          day=excluded.day, next_at=excluded.next_at
        WHERE next_at <= ? AND (day < excluded.day OR (day=excluded.day AND count < ?))
        RETURNING count`,
      args: [source.name, day, lease, at, source.perDay],
    });
    if (result.rows.length) return lease;
    if (attempt) break;
    const current = await db.execute({
      sql: "SELECT next_at FROM show_budgets WHERE source=?",
      args: [source.name],
    });
    const delay = Number(current.rows[0]?.next_at) - now();
    if (!(delay > 0 && delay <= MAX_WAIT_MS && delay < remaining(lookup))) break;
    await wait(delay);
  }
  throw new Error("Provider busy");
};

const read = async <T>(
  lookup: Lookup,
  source: Source,
  request: UpstreamRequest,
  parse: (body: string) => T,
): Promise<T> => {
  const { db, upstream, now, origin } = lookup;
  const cacheRequest = { ...request, cacheKey: source.ttlSeconds + ":" + request.cacheKey };
  if (source.ttlSeconds) {
    const cached = await cachedAnswer(upstream, origin, cacheRequest);
    if (cached !== null) return JSON.parse(cached) as T;
  }
  const lease = await reserve(lookup, source);
  const answer = await askUpstream(upstream, { ...request, timeoutMs: remaining(lookup) });
  const at = now();
  let next = at + source.spacingMs;
  if (!answer.ok && answer.status === 429) {
    const retry = answer.retryAfter?.trim() ?? "";
    const until = /^\d+$/.test(retry) ? at + Number(retry) * 1000 : Date.parse(retry);
    next = Math.max(next, Number.isSafeInteger(until) && until > at ? until : at + 3600000);
  }
  await db.execute({
    sql: "UPDATE show_budgets SET next_at=? WHERE source=? AND next_at=?",
    args: [next, source.name, lease],
  });
  if (!answer.ok) throw new Error("Provider unavailable");
  const result = parse(answer.body);
  if (source.ttlSeconds) await keepAnswer(upstream, origin, cacheRequest, JSON.stringify(result));
  return result;
};

const parsed = (shows: FollowShow[] | null): FollowShow[] => {
  if (!shows) throw new Error("Invalid provider reply");
  return shows;
};

const countryName = (code: string) => new Intl.DisplayNames(["en"], { type: "region" }).of(code);

export const showSources = (env: ShowSecrets): Source[] => {
  const limits = settings(env.SHOW_LIMITS);
  const sources: Source[] = [];
  const bands = budget(limits.bandsintown);
  const appId = env.BANDSINTOWN_APP_ID?.trim();
  if (bands && appId)
    sources.push({
      name: "bandsintown",
      ...bands,
      read: async (lookup, source) => {
        const { artist, countryCode } = lookup;
        if (artist === "." || artist === "..") throw new Error("Invalid artist");
        const url = `https://rest.bandsintown.com/artists/${encodeURIComponent(artist)}/events?date=upcoming`;
        return read(
          lookup,
          source,
          {
            url: url + "&app_id=" + encodeURIComponent(appId),
            cacheKey: url + "#" + countryCode,
            ttlSeconds: source.ttlSeconds,
            secrets: [appId],
            headers: {},
          },
          (body) =>
            parsed(
              bandsintownShows(JSON.parse(body), artist, countryCode, countryName(countryCode)),
            ),
        );
      },
    });
  const songkick = budget(limits.songkick);
  const apiKey = env.SONGKICK_API_KEY?.trim();
  if (songkick && apiKey && songkick.perDay >= 2 && songkick.spacingMs <= MAX_WAIT_MS)
    sources.push({
      name: "songkick",
      ...songkick,
      read: async (lookup, source) => {
        const { artist, countryCode } = lookup;
        const api = "https://api.songkick.com/api/3.0";
        const search = api + "/search/artists.json?query=" + encodeURIComponent(artist);
        const token = "apikey=" + encodeURIComponent(apiKey);
        const shared = { ttlSeconds: source.ttlSeconds, secrets: [apiKey], headers: {} };
        const id = await read(
          lookup,
          source,
          { ...shared, url: search + "&" + token, cacheKey: search },
          (body) => songkickArtistId(JSON.parse(body), artist),
        );
        if (id === null) return [];
        const calendar = api + "/artists/" + id + "/calendar.json";
        return read(
          lookup,
          source,
          { ...shared, url: calendar + "?" + token, cacheKey: calendar + "#" + countryCode },
          (body) =>
            parsed(songkickShows(JSON.parse(body), artist, countryCode, countryName(countryCode))),
        );
      },
    });

  const eventim = budget(limits.eventim);
  const pages = new Map<string, string>();
  for (const [artist, url] of Object.entries(settings(env.EVENTIM_BR_ARTISTS))) {
    if (
      typeof url === "string" &&
      /^https:\/\/www\.eventim\.com\.br\/(?:en\/)?artist\/[a-z0-9_-]+\/?$/i.test(url)
    )
      pages.set(followArtistKey(artist), url);
  }
  if (eventim && pages.size)
    sources.push({
      name: "eventim",
      ...eventim,
      read: async (lookup, source) => {
        const { artist, countryCode } = lookup;
        const url = pages.get(followArtistKey(artist));
        if (countryCode !== "BR" || !url) return [];
        return read(
          lookup,
          source,
          {
            url,
            cacheKey: url + "#" + artist,
            ttlSeconds: source.ttlSeconds,
            secrets: [],
            headers: { accept: "text/html" },
            html: true,
          },
          (body) => parsed(eventimShows(body, artist, countryCode)),
        );
      },
    });
  return sources;
};

// Keep the publisher's evidence and any extra fields out of the public projection.
const publicShows = (value: unknown, key: string) => {
  const shows: unknown = JSON.parse(String(value));
  const parsed = showsResponse({ shows, failed: [] }, key);
  if (!parsed || !Array.isArray(shows) || !shows.every((s) => s.artistKey === key))
    throw new Error("Invalid calendar");
  return parsed.shows.map((show) => {
    const { id, artistKey, country, startsAt, venueStart, city, venue, ticketUrl } = show;
    if (!/^weekly:\S+$/.test(id) || country !== "BR" || !weeklyLink(ticketUrl))
      throw new Error("Invalid calendar entry");
    return {
      id,
      artistKey,
      country,
      startsAt,
      ...(venueStart !== undefined && { venueStart }),
      city,
      venue,
      ticketUrl,
      ...(show.festivalName && { festivalName: show.festivalName }),
      ...(show.soldOut === true && { soldOut: true }),
      ...(show.announcement === true && { announcement: true }),
    };
  });
};

// The first row lists every followed artist, including those with no published dates.
// Only nonempty calendars need individual Hrana rows and public projection (#3237).
export const followedCalendar = async (db: Client, accountId: string, maxFollows: number) => {
  // Turso rejects ORDER BY inside json_group_array, so sort its input explicitly.
  // CROSS JOIN keeps the account first so SQLite looks up weekly_shows by artist key.
  const { rows } = await db.execute({
    sql: `WITH followed AS (
            SELECT id FROM follows
            WHERE account_id=? AND deleted=0 AND level='shows' ORDER BY id LIMIT ?
          )
          SELECT NULL AS artist_key, json_group_array(id) AS artists, NULL AS shows, NULL AS suppressed
          FROM (SELECT id FROM followed ORDER BY id)
          UNION ALL
          SELECT w.artist_key, NULL, w.shows, w.suppressed
          FROM followed f CROSS JOIN weekly_shows w ON w.artist_key=f.id
          WHERE w.shows <> '[]' OR w.suppressed <> '[]'
          ORDER BY artist_key`,
    args: [accountId, maxFollows + 1],
  });
  const artistKeys: unknown = JSON.parse(String(rows[0]?.artists));
  if (
    !Array.isArray(artistKeys) ||
    !artistKeys.every((key) => typeof key === "string" && key.trim())
  )
    throw new Error("Invalid calendar artist");
  if (artistKeys.length > maxFollows) throw new Error("Calendar exceeds follow limit");
  const shows: FollowShow[] = [];
  const suppressed: FollowShow[] = [];
  for (const row of rows.slice(1)) {
    const key = String(row.artist_key);
    shows.push(...publicShows(row.shows, key));
    suppressed.push(...publicShows(row.suppressed, key));
  }
  return { artistKeys, shows, suppressed };
};

const weeklyShows = async ({ db, artist }: Lookup) => {
  const key = followArtistKey(artist);
  const {
    rows: [row],
  } = await db.execute({
    sql: "SELECT shows, suppressed FROM weekly_shows WHERE artist_key=?",
    args: [key],
  });
  return row
    ? { shows: publicShows(row.shows, key), suppressed: publicShows(row.suppressed, key) }
    : { shows: [], suppressed: [] };
};

export const lookupShows = async (sources: Source[], options: LookupOptions) => {
  const lookup = { ...options, deadline: options.now() + LOOKUP_MS };
  // The deadline covers cache and database waits too. Keep each completed source.
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Show lookup timed out")), LOOKUP_MS);
  });
  try {
    const [weekly, ...answers] = await Promise.allSettled([
      options.countryCode === "BR" ? Promise.race([weeklyShows(lookup), timeout]) : null,
      ...sources.map((source) => Promise.race([source.read(lookup, source), timeout])),
    ] as const);
    const calendar = weekly.status === "fulfilled" ? weekly.value : null;
    return {
      shows: [
        ...(calendar?.shows ?? []),
        ...answers.flatMap((r) => (r.status === "fulfilled" ? r.value : [])),
      ],
      ...(calendar && { suppressed: calendar.suppressed }),
      // Older clients reject the entire reply for any unknown name in failed.
      ...(weekly.status === "rejected" && { weeklyFailed: true }),
      failed: sources.filter((_, i) => answers[i]?.status === "rejected").map((s) => s.name),
    };
  } finally {
    clearTimeout(timer);
  }
};
