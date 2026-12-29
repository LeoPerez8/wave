import {
  bandsintownShows,
  eventimShows,
  followArtistKey,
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

export interface ShowSecrets {
  readonly BANDSINTOWN_APP_ID?: string;
  readonly SONGKICK_API_KEY?: string;
  readonly EVENTIM_BR_ARTISTS?: string;
  readonly SHOW_LIMITS?: string;
}

interface Lookup {
  readonly db: Client;
  readonly upstream: Upstream;
  readonly now: () => number;
  readonly wait: (ms: number) => Promise<void>;
  readonly origin: string;
  readonly artist: string;
  readonly countryCode: string;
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
const reserve = async ({ db, now, wait }: Lookup, source: Source): Promise<number> => {
  for (let attempt = 0; attempt < 2; attempt++) {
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
    if (!(delay > 0 && delay <= MAX_WAIT_MS)) break;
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
  if (source.ttlSeconds) {
    const cached = await cachedAnswer(upstream, origin, request);
    if (cached !== null) return JSON.parse(cached) as T;
  }
  const lease = await reserve(lookup, source);
  const answer = await askUpstream(upstream, request);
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
  if (source.ttlSeconds) await keepAnswer(upstream, origin, request, JSON.stringify(result));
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

export const lookupShows = async (sources: Source[], lookup: Lookup) => {
  const answers = await Promise.allSettled(sources.map((source) => source.read(lookup, source)));
  return {
    shows: answers.flatMap((r) => (r.status === "fulfilled" ? r.value : [])),
    failed: sources.filter((_, i) => answers[i]?.status === "rejected").map((s) => s.name),
  };
};
