/**
 * What the service's provider routes share: one fixed request to
 * a provider, answered from Cloudflare's cache when another phone asked it
 * lately, and otherwise from the provider, with the Worker's own key. An
 * answer is cached by the provider request alone, never by the account that
 * asked. Only a successful answer of the expected type gets through: anything else, the
 * provider's error body included, is the caller's failure.
 *
 * Nothing here logs: a request names a song or an artist.
 */

/** The part of Cloudflare's Cache API the proxy uses (`caches.default`), or a stand-in in the tests. */
export interface ProxyCache {
  readonly match: (key: string) => Promise<Response | undefined>;
  readonly put: (key: string, response: Response) => Promise<void>;
}

/**
 * How the proxy reaches the providers and the cache: the Worker's `fetch` with a time limit
 * (`timedFetch`) and `caches.default`.
 */
export interface Upstream {
  /** Asks a provider; a request that takes too long rejects. */
  readonly fetch: (url: string, init: RequestInit) => Promise<Response>;
  readonly cache: ProxyCache | null;
}

/** One request to a provider, as the service makes it. */
export interface UpstreamRequest {
  /** What the provider is asked, the key included when it goes in the URL. */
  readonly url: string;
  /** What the request is cached by: the provider request without any key. */
  readonly cacheKey: string;
  readonly headers: Readonly<Record<string, string>>;
  /** How long its answer is kept for other phones. */
  readonly ttlSeconds: number;
  /** Values an answer may never hold (the provider's key). */
  readonly secrets: readonly string[];
  readonly html?: boolean;
  readonly timeoutMs?: number;
}

import { sha256Hex } from "@wave/core";

/** A successful body, or a failure with any status and retry delay the provider sent. */
export type UpstreamResult =
  | { readonly ok: true; readonly body: string }
  | { readonly ok: false; readonly status: number | null; readonly retryAfter?: string | null };

/** What the proxy names itself to providers. */
const PROXY_USER_AGENT = "Wave (https://github.com/LeoPerez8/wave)";

/** A provider request that takes longer than this has failed. */
const UPSTREAM_TIMEOUT_MS = 10_000;

/**
 * The runtime's `fetch`, failing a request after `UPSTREAM_TIMEOUT_MS`. The timer lives here,
 * not in `askUpstream`, so the start-up warm-up (warmup.ts), where the runtime refuses timers,
 * runs all of `askUpstream` against a stand-in.
 */
export const timedFetch = (url: string, init: RequestInit): Promise<Response> =>
  fetch(url, { ...init, signal: init.signal ?? AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });

/**
 * Where [request]'s answer is cached: a URL on the service's own [origin]
 * (the Cache API keeps entries by URL), named by a hash of the provider
 * request, so the key holds no song or artist.
 */
const cacheUrl = async (origin: string, request: UpstreamRequest): Promise<string> =>
  `${origin}/upstream-cache/${await sha256Hex(request.cacheKey)}`;

/** Whether [text] holds any of [secrets], as is, URL-encoded or JSON-escaped. */
const holdsSecret = (text: string, secrets: readonly string[]): boolean =>
  secrets.some(
    (secret) =>
      secret !== "" &&
      [secret, encodeURIComponent(secret), JSON.stringify(secret).slice(1, -1)].some((form) =>
        text.includes(form),
      ),
  );

/** [request]'s answer kept by another request lately; null when there's none or the cache fails. */
export const cachedAnswer = async (
  upstream: Upstream,
  origin: string,
  request: UpstreamRequest,
): Promise<string | null> => {
  if (upstream.cache === null) return null;
  try {
    const hit = await upstream.cache.match(await cacheUrl(origin, request));
    return hit === undefined ? null : await hit.text();
  } catch {
    return null;
  }
};

/**
 * Whether [response], with [body], is a JSON answer: so typed, and an object or a list. The
 * service passes it on unread, and the phone parses it; parsing it here too cost up to 3 ms of
 * CPU on a large answer (#2070).
 */
const isJsonAnswer = (response: Response, body: string): boolean =>
  /^application\/([a-z0-9.+-]*\+)?json\b/i.test(response.headers.get("content-type") ?? "") &&
  /^\s*[[{]/.test(body);

/**
 * Asks the provider [request], with no redirect followed: its body when it
 * answered 200 with the expected type and none of [request]'s secrets, a failure
 * otherwise. Never rejects.
 */
export const askUpstream = async (
  upstream: Upstream,
  request: UpstreamRequest,
): Promise<UpstreamResult> => {
  let response: Response;
  try {
    response = await upstream.fetch(request.url, {
      headers: { "user-agent": PROXY_USER_AGENT, ...request.headers },
      redirect: "manual",
      ...(request.timeoutMs === undefined
        ? {}
        : {
            signal: AbortSignal.timeout(Math.min(request.timeoutMs, UPSTREAM_TIMEOUT_MS)),
          }),
    });
  } catch {
    return { ok: false, status: null };
  }
  if (response.status !== 200) {
    await response.body?.cancel().catch(() => {});
    return { ok: false, status: response.status, retryAfter: response.headers.get("retry-after") };
  }
  try {
    const body = await response.text();
    const valid = request.html
      ? /^text\/html\b/i.test(response.headers.get("content-type") ?? "")
      : isJsonAnswer(response, body);
    if (!valid) return { ok: false, status: response.status };
    if (holdsSecret(body, request.secrets)) return { ok: false, status: response.status };
    return { ok: true, body };
  } catch {
    return { ok: false, status: response.status };
  }
};

/** Keeps [body] as [request]'s answer for its time; a cache that fails only costs a later request. */
export const keepAnswer = async (
  upstream: Upstream,
  origin: string,
  request: UpstreamRequest,
  body: string,
): Promise<void> => {
  if (upstream.cache === null) return;
  try {
    await upstream.cache.put(
      await cacheUrl(origin, request),
      new Response(body, {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": `public, max-age=${request.ttlSeconds}`,
        },
      }),
    );
  } catch {
    // Nothing to do: the next phone asks the provider.
  }
};

/** A provider's answer as the service gives it to the phone: the JSON alone, kept by nobody on the way. */
export const proxiedAnswer = (body: string): Response =>
  new Response(body, {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
