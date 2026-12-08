/**
 * What the route tests share: a fresh libSQL database file with the
 * migrations run, which the service reaches as the Worker reaches Turso, a fake Google that signs ID tokens with a generated key and
 * serves it as a JWKS, and helpers to call the service as a phone would.
 *
 * Setup is paid once per test process: the migrations run once into a template
 * file that each test gets its own copy of, and the fake Google's keys are
 * generated once and shared by every harness.
 */

import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import { type Client, type Transaction, createClient } from "@libsql/client";
import { sha256Hex } from "@wave/core";
import type { Collaboration, EndedCollaboration } from "./collaborations.ts";
import { GOOGLE_CERTS_URL } from "./google.ts";
import { type SyncLimits, SYNC_LIMITS } from "./limits.ts";
import { migrate } from "./migrations.ts";
import { type Client as Database, tursoDatabase } from "./turso.ts";
import type { ProxyCache, Upstream } from "./proxy.ts";
import {
  type LogBucket,
  type RateLimiter,
  type ServiceMemory,
  type SyncServiceOptions,
  createSyncService,
} from "./service.ts";

const CLIENT_ID = "wave-web-client.apps.googleusercontent.com";

/** A `SOULSEEK_KEY` for the tests: base64 of 32 bytes. */
const SOULSEEK_KEY = Buffer.alloc(32, 7).toString("base64");

const encoder = new TextEncoder();

const base64url = (bytes: Uint8Array): string =>
  Buffer.from(bytes)
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

const base64urlJson = (value: unknown): string => base64url(encoder.encode(JSON.stringify(value)));

const generateKey = async (): Promise<CryptoKeyPair> =>
  (await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;

/** The claims a test's ID token carries; any can be overridden or left out (`undefined`). */
export interface TokenClaims {
  readonly [claim: string]: unknown;
}

/** A stand-in for Google: it signs ID tokens and serves its public key at Google's certs URL. */
export interface FakeGoogle {
  /** A signed ID token for [claims] over the defaults (a verified email, Wave's client id, valid for an hour). */
  readonly idToken: (claims?: TokenClaims) => Promise<string>;
  /** An ID token that names Google's key but is signed with another one. */
  readonly forgedIdToken: (claims?: TokenClaims) => Promise<string>;
  /** `fetch` as the service sees it: Google's certs URL answers the fake JWKS. */
  readonly fetch: typeof fetch;
  /** How many times the certs were fetched. */
  readonly certFetches: () => number;
}

const KID = "test-key-1";

/** Google's signing key, the forger's key and the public half Google serves. */
interface GoogleKeys {
  readonly key: CryptoKeyPair;
  readonly forger: CryptoKeyPair;
  readonly jwk: JsonWebKey;
}

const generateGoogleKeys = async (): Promise<GoogleKeys> => {
  const [key, forger] = await Promise.all([generateKey(), generateKey()]);
  return { key, forger, jwk: await crypto.subtle.exportKey("jwk", key.publicKey) };
};

/** The keys every harness in this process shares; RSA key generation is slow. */
let sharedGoogleKeys: Promise<GoogleKeys> | undefined;

const fakeGoogle = async (now: () => number, ownKeys: boolean): Promise<FakeGoogle> => {
  const { key, forger, jwk } = ownKeys
    ? await generateGoogleKeys()
    : await (sharedGoogleKeys ??= generateGoogleKeys());
  let fetches = 0;

  const sign = async (privateKey: CryptoKey, claims: TokenClaims = {}): Promise<string> => {
    const seconds = Math.floor(now() / 1000);
    const payload = Object.fromEntries(
      Object.entries({
        iss: "https://accounts.google.com",
        aud: CLIENT_ID,
        sub: "google-sub-1",
        email: "ana@example.com",
        email_verified: true,
        iat: seconds,
        exp: seconds + 3600,
        ...claims,
      }).filter(([, value]) => value !== undefined),
    );
    const head = `${base64urlJson({ alg: "RS256", kid: KID, typ: "JWT" })}.${base64urlJson(payload)}`;
    const signature = await crypto.subtle.sign(
      "RSASSA-PKCS1-v1_5",
      privateKey,
      encoder.encode(head),
    );
    return `${head}.${base64url(new Uint8Array(signature))}`;
  };

  return {
    idToken: (claims) => sign(key.privateKey, claims),
    forgedIdToken: (claims) => sign(forger.privateKey, claims),
    fetch: async (input) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url !== GOOGLE_CERTS_URL) return new Response("not found", { status: 404 });
      fetches++;
      return Response.json(
        { keys: [{ ...jwk, kid: KID, alg: "RS256", use: "sig" }] },
        { headers: { "cache-control": "public, max-age=3600" } },
      );
    },
    certFetches: () => fetches,
  };
};

const fileUrl = (path: string): string => `file:${path.replaceAll("\\", "/")}`;

/**
 * Tells [db]'s idle connection, the one every call borrows unless calls overlap,
 * to keep its journal in memory and not wait for the disk after a write. A test's
 * database is thrown away, and those waits were most of the suite's time.
 */
export const skipDurability = async (db: Client): Promise<void> => {
  await db.execute("PRAGMA journal_mode = MEMORY");
  await db.execute("PRAGMA synchronous = OFF");
};

/** Where this process keeps its templates; removed when the process exits. */
let templateDir: string | undefined;

/** A migrated database file per `until` (`""` for every migration), made on first use. */
const templates = new Map<string, Promise<string>>();

const makeTemplate = async (until: string | undefined): Promise<string> => {
  if (templateDir === undefined) {
    const dir = mkdtempSync(join(tmpdir(), "wave-sync-template-"));
    templateDir = dir;
    process.once("exit", () => {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // A temp dir; Windows may still hold a file a moment.
      }
    });
  }
  const path = join(templateDir, `${until ?? "all"}.db`);
  // One connection, so the pragmas hold for every migration: the template is
  // only copied, so it needs no journal and no fsync after each statement.
  const db = createClient({ url: fileUrl(path), concurrency: 1 });
  try {
    await db.execute("PRAGMA journal_mode = OFF");
    await db.execute("PRAGMA synchronous = OFF");
    await migrate(db, until === undefined ? {} : { until });
  } finally {
    db.close();
  }
  return path;
};

/** A copy of the template for [until] in a new temp folder. */
const copyTemplate = async (until: string | undefined): Promise<{ dir: string; url: string }> => {
  const key = until ?? "";
  let template = templates.get(key);
  if (template === undefined) {
    template = makeTemplate(until);
    templates.set(key, template);
  }
  const source = await template;
  const dir = mkdtempSync(join(tmpdir(), "wave-sync-"));
  const path = join(dir, "sync.db");
  copyFileSync(source, path);
  return { dir, url: fileUrl(path) };
};

const removeDir = (dir: string): void => {
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows can hold the file a moment after closing; it's a temp dir.
  }
};

/**
 * The URL of a fresh database file, deleted when the test file ends. With
 * [until], only the migrations up to that one have run, to stand for an older
 * database. Each is a copy of a template migrated once per process, so no test
 * sees another's rows.
 */
export const freshDatabaseFile = async (
  options: { readonly until?: string } = {},
): Promise<string> => {
  const { dir, url } = await copyTemplate(options.until);
  after(() => removeDir(dir));
  return url;
};

/** A client on a fresh database file, as `freshDatabaseFile` makes, closed and deleted when the test file ends. */
export const freshDatabase = async (options: { readonly until?: string } = {}): Promise<Client> => {
  const { dir, url } = await copyTemplate(options.until);
  const db = createClient({ url });
  after(() => {
    db.close();
    removeDir(dir);
  });
  await skipDurability(db);
  return db;
};

/**
 * A session for the Google account [sub], made as the rows an older database held: today's
 * sign-in writes columns a database stopped at an earlier migration doesn't have yet.
 */
export const sessionInOlderDatabase = async (
  db: Client,
  at: number,
  {
    sub = "google-sub-1",
    email = "ana@example.com",
    name = null,
  }: { readonly sub?: string; readonly email?: string; readonly name?: string | null } = {},
): Promise<string> => {
  const sessionToken = base64url(crypto.getRandomValues(new Uint8Array(32)));
  await db.batch(
    [
      {
        sql: `INSERT INTO accounts (id, google_sub, email, name, created_at)
              SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE google_sub = ?)`,
        args: [crypto.randomUUID(), sub, email, name, at, sub],
      },
      {
        sql: `INSERT INTO sessions (token_hash, account_id, created_at, last_used_at)
              SELECT ?, id, ?, ? FROM accounts WHERE google_sub = ?`,
        args: [await sha256Hex(sessionToken), at, at, sub],
      },
    ],
    "write",
  );
  return sessionToken;
};

/** [db] as the service sees it, calling [counted] at each query it sends. */
const countingQueries = (db: Database, counted: () => void): Database => ({
  execute: (statement) => {
    counted();
    return db.execute(statement);
  },
  batch: (statements, mode) => {
    counted();
    return db.batch(statements, mode);
  },
  transaction: (mode) => {
    counted();
    return db.transaction(mode);
  },
});

/** A stand-in for Cloudflare's rate limiting binding: [limit] calls per key in each minute of [now]. */
const minuteLimiter = (limit: number, now: () => number): RateLimiter => {
  const counts = new Map<string, number>();
  let minute = -1;
  return {
    limit: async ({ key }) => {
      const current = Math.floor(now() / 60_000);
      if (current !== minute) {
        counts.clear();
        minute = current;
      }
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return { success: count <= limit };
    },
  };
};

/** Genius's token as the tests' Worker holds it. */
export const GENIUS_TOKEN = "genius-test-token-3f9a";

/** Ticketmaster's key as the tests' Worker holds it. */
export const TICKETMASTER_KEY = "tm-test-key-8c1d";

/** One request the fake upstream got. */
export interface UpstreamCall {
  readonly url: string;
  readonly headers: Headers;
  /** When it was sent, on the harness's clock. */
  readonly at: number;
}

/**
 * A stand-in for Genius, Ticketmaster and Cloudflare's cache:
 * it records each request and answers with [answer], 200 and an empty
 * Genius reply by default. The cache keeps an answer for its `max-age` on
 * the harness's clock.
 */
export interface FakeUpstream extends Upstream {
  readonly calls: UpstreamCall[];
  answer: (url: string) => Response | Promise<Response>;
  /** How many answers the cache holds. */
  readonly cached: () => number;
}

const fakeUpstream = (now: () => number): FakeUpstream => {
  const kept = new Map<string, { body: string; headers: Headers; until: number }>();
  const cache: ProxyCache = {
    match: async (key) => {
      const entry = kept.get(key);
      if (entry === undefined || now() >= entry.until) return undefined;
      return new Response(entry.body, { headers: entry.headers });
    },
    put: async (key, response) => {
      const maxAge = /max-age=(\d+)/.exec(response.headers.get("cache-control") ?? "");
      if (maxAge === null) return;
      kept.set(key, {
        body: await response.text(),
        headers: response.headers,
        until: now() + Number(maxAge[1]) * 1000,
      });
    },
  };
  const upstream: FakeUpstream = {
    calls: [],
    answer: () => Response.json({ meta: { status: 200 }, response: { hits: [] } }),
    cached: () => [...kept.values()].filter((entry) => now() < entry.until).length,
    cache,
    // Follows a redirect unless told not to, as the Worker's fetch does.
    fetch: async function follow(url, init): Promise<Response> {
      upstream.calls.push({ url, headers: new Headers(init.headers), at: now() });
      const response = await upstream.answer(url);
      const location = response.headers.get("location");
      if (init.redirect === "manual" || location === null || response.status < 300) return response;
      if (response.status >= 400) return response;
      return follow(location, init);
    },
  };
  return upstream;
};

/** A running service over a fresh database, with a clock the test moves. */
export interface Harness {
  readonly db: Client;
  /** The stand-in for Turso the service reaches [db] through, with the requests it got. */
  readonly turso: ReturnType<typeof fakeTurso>;
  /** How many queries the service has sent the database (the test's own, through `db`, aren't counted). */
  readonly queries: () => number;
  /** What the service has logged. */
  readonly logs: readonly string[];
  readonly google: FakeGoogle;
  /** What stands for Genius, Ticketmaster and Cloudflare's cache. */
  readonly upstream: FakeUpstream;
  /**
   * What the service's waits for a provider's turn do: by default they move
   * the clock on by the time waited, as a real wait would.
   */
  wait: (ms: number) => Promise<void>;
  /** The service's clock, in ms since the epoch. */
  now: number;
  /** Calls the service. */
  readonly request: (method: string, path: string, init?: RequestOptions) => Promise<Response>;
  /** Signs in with an ID token for [claims] and gives the session token. */
  readonly signIn: (claims?: TokenClaims) => Promise<string>;
  /** What stands for the `wave-logs` R2 bucket. */
  readonly logBucket: FakeLogBucket;
}

/** An object the fake log bucket holds. */
export interface StoredLog {
  readonly bytes: Uint8Array;
  readonly contentType: string | undefined;
}

/** The `wave-logs` bucket in memory, with R2's `put`, `list` (pages of [pageSize]) and `delete`. */
export interface FakeLogBucket extends LogBucket {
  readonly objects: Map<string, StoredLog>;
  /** How many times it was listed: a Class A operation. */
  readonly lists: () => number;
}

export const fakeLogBucket = (pageSize = 1_000): FakeLogBucket => {
  const objects = new Map<string, StoredLog>();
  let lists = 0;
  return {
    objects,
    lists: () => lists,
    put: async (key, value, options) => {
      const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
      objects.set(key, {
        bytes: new Uint8Array(bytes),
        contentType: options?.httpMetadata?.contentType,
      });
      return {};
    },
    list: async ({ prefix, cursor }) => {
      lists++;
      const keys = [...objects.keys()].filter((key) => key.startsWith(prefix)).sort();
      const from = cursor === undefined ? 0 : Number(cursor);
      const page = keys.slice(from, from + pageSize);
      const truncated = from + pageSize < keys.length;
      return {
        objects: page.map((key) => ({ key })),
        truncated,
        ...(truncated ? { cursor: String(from + pageSize) } : {}),
      };
    },
    delete: async (keys) => {
      for (const key of keys) objects.delete(key);
    },
  };
};

export interface RequestOptions {
  readonly session?: string;
  readonly json?: unknown;
  readonly body?: string | Uint8Array;
  readonly headers?: Readonly<Record<string, string>>;
}

export interface HarnessOptions {
  readonly updatePassSigningKey?: string;
  readonly googleDesktopClientId?: string;
  readonly allowedEmails?: string;
  readonly limits?: Partial<SyncLimits>;
  readonly pullPageSize?: number;
  /** `SOULSEEK_KEY`; `SOULSEEK_KEY` above by default, null for none. */
  readonly soulseekKey?: string | null;
  /** The Soulseek keys by secret name, as the Worker has them; when given, `soulseekKey` is ignored. */
  readonly soulseekKeys?: Readonly<Record<string, string>>;
  /** What the service keeps between requests; a fresh one by default. */
  readonly memory?: ServiceMemory;
  /** Genius's token; `GENIUS_TOKEN` by default, null for a Worker without it. */
  readonly geniusToken?: string | null;
  /** Ticketmaster's key; `TICKETMASTER_KEY` by default, null for a Worker without it. */
  readonly ticketmasterKey?: string | null;
  /** Gives this harness's fake Google keys of its own instead of the ones the process shares. */
  readonly ownGoogleKeys?: boolean;
  /** The log bucket; a fresh fake by default, null for a Worker without the binding. */
  readonly logBucket?: FakeLogBucket | null;
}

export const harness = async (options: HarnessOptions = {}, db?: Client): Promise<Harness> => {
  db ??= await freshDatabase();
  const state = { now: Date.UTC(2026, 9, 14, 12) };
  const clock = (): number => state.now;
  const google = await fakeGoogle(clock, options.ownGoogleKeys === true);
  let queries = 0;
  const logs: string[] = [];
  const limits = { ...SYNC_LIMITS, ...options.limits };
  const upstream = fakeUpstream(clock);
  const logBucket = options.logBucket === undefined ? fakeLogBucket() : options.logBucket;
  const geniusToken = options.geniusToken === undefined ? GENIUS_TOKEN : options.geniusToken;
  const ticketmasterKey =
    options.ticketmasterKey === undefined ? TICKETMASTER_KEY : options.ticketmasterKey;
  const pace = {
    wait: async (ms: number): Promise<void> => {
      const until = state.now + ms;
      await Promise.resolve();
      state.now = Math.max(state.now, until);
    },
  };
  const turso = fakeTurso(db);
  const serviceOptions: SyncServiceOptions = {
    // As the Worker reaches Turso (src/turso.ts), with [db]'s file behind a stand-in for it.
    db: countingQueries(
      tursoDatabase({ url: "libsql://wave-sync.turso.test", fetch: turso.fetch }),
      () => queries++,
    ),
    addressLimiter: minuteLimiter(limits.maxRequestsPerAddressPerMinute, clock),
    failedLookupLimiter: minuteLimiter(limits.maxFailedLookupsPerAddressPerMinute, clock),
    googleClientId: CLIENT_ID,
    ...(options.updatePassSigningKey === undefined
      ? {}
      : { updatePassSigningKey: options.updatePassSigningKey }),
    ...(options.googleDesktopClientId === undefined
      ? {}
      : { googleDesktopClientId: options.googleDesktopClientId }),
    fetch: google.fetch,
    now: clock,
    limits,
    log: (message) => logs.push(message),
    upstream,
    wait: (ms) => pace.wait(ms),
    ...(ticketmasterKey === null
      ? {}
      : {
          ticketmaster: {
            token: ticketmasterKey,
            limiter: minuteLimiter(limits.maxTicketmasterRequestsPerMinute, clock),
          },
        }),
    ...(geniusToken === null
      ? {}
      : {
          genius: {
            token: geniusToken,
            limiter: minuteLimiter(limits.maxGeniusRequestsPerMinute, clock),
          },
        }),
    ...(logBucket === null ? {} : { logBucket }),
    ...(options.memory === undefined ? {} : { memory: options.memory }),
    ...(options.allowedEmails === undefined ? {} : { allowedEmails: options.allowedEmails }),
    ...(options.pullPageSize === undefined ? {} : { pullPageSize: options.pullPageSize }),
    ...(options.soulseekKeys !== undefined
      ? { soulseekKeys: options.soulseekKeys }
      : options.soulseekKey === null
        ? {}
        : { soulseekKeys: { SOULSEEK_KEY: options.soulseekKey ?? SOULSEEK_KEY } }),
  };
  const service = createSyncService(serviceOptions);

  const request = (method: string, path: string, init: RequestOptions = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (init.session !== undefined) headers.set("authorization", `Bearer ${init.session}`);
    let body: string | Uint8Array | undefined = init.body;
    if (init.json !== undefined) {
      body = JSON.stringify(init.json);
      headers.set("content-type", "application/json");
    }
    return service(
      new Request(`https://sync.wave.test${path}`, {
        method,
        headers,
        // A stream body (a log upload's test) needs `duplex`, which the DOM's types don't know.
        ...(body === undefined ? {} : ({ body, duplex: "half" } as RequestInit)),
      }),
    );
  };

  const signIn = async (claims?: TokenClaims): Promise<string> => {
    const response = await request("POST", "/v1/session", {
      json: { idToken: await google.idToken(claims) },
    });
    if (response.status !== 200) throw new Error(`sign-in answered ${response.status}`);
    const { sessionToken } = (await response.json()) as { sessionToken: string };
    return sessionToken;
  };

  return {
    db,
    turso,
    queries: () => queries,
    logs,
    google,
    upstream,
    get wait() {
      return pace.wait;
    },
    set wait(value: (ms: number) => Promise<void>) {
      pace.wait = value;
    },
    get now(): number {
      return state.now;
    },
    set now(value: number) {
      state.now = value;
    },
    request,
    signIn,
    logBucket: logBucket ?? fakeLogBucket(),
  };
};

/** A row as the service answers it. */
export type PulledRow = Readonly<Record<string, unknown>> & { readonly id: string };

/** What `GET /v1/pull` answers. */
export interface Pulled {
  readonly songs: readonly PulledRow[];
  readonly playlists: readonly PulledRow[];
  readonly playlistEntries: readonly PulledRow[];
  readonly favorites: readonly PulledRow[];
  readonly preferences: readonly PulledRow[];
  readonly plays: readonly PulledRow[];
  readonly follows: readonly PulledRow[];
  readonly hiddenReleases: readonly PulledRow[];
  readonly notifiedShows: readonly PulledRow[];
  readonly dismissedSuggestions: readonly PulledRow[];
  readonly dislikes: readonly PulledRow[];
  readonly looks: readonly PulledRow[];
  readonly cursor: string;
  readonly more: boolean;
  readonly collaborations: readonly Collaboration[];
  readonly endedCollaborations: readonly EndedCollaboration[];
}

/** Pushes [body] and fails the test unless it's accepted. */
export const push = async (
  service: Harness,
  session: string,
  body: unknown,
): Promise<Readonly<Record<string, unknown>>> => {
  const response = await service.request("POST", "/v1/push", { session, json: body });
  const answer = (await response.json()) as Readonly<Record<string, unknown>>;
  if (response.status !== 200) {
    throw new Error(`push answered ${response.status}: ${JSON.stringify(answer)}`);
  }
  return answer;
};

/** Pulls one page after [since] and fails the test unless it's answered. */
export const pull = async (service: Harness, session: string, since?: string): Promise<Pulled> => {
  const query = since === undefined ? "" : `?since=${encodeURIComponent(since)}`;
  const response = await service.request("GET", `/v1/pull${query}`, { session });
  if (response.status !== 200) throw new Error(`pull answered ${response.status}`);
  return (await response.json()) as Pulled;
};

/** Every page after [since], joined. */
export const pullAll = async (
  service: Harness,
  session: string,
  since?: string,
): Promise<Pulled & { readonly pages: number }> => {
  const joined: Record<string, PulledRow[]> = {};
  let cursor = since;
  let pages = 0;
  for (;;) {
    const page = await pull(service, session, cursor);
    pages++;
    for (const [key, value] of Object.entries(page)) {
      if (Array.isArray(value)) (joined[key] ??= []).push(...(value as PulledRow[]));
    }
    cursor = page.cursor;
    if (!page.more) return { ...(joined as unknown as Pulled), cursor, more: false, pages };
  }
};

/**
 * `DELETE /v1/account` with [session], confirmed by a just-issued ID token for
 * [claims] (Ana's Google account by default), as the app sends it.
 */
export const requestAccountDeletion = async (
  service: Harness,
  session: string,
  claims?: TokenClaims,
): Promise<Response> =>
  service.request("DELETE", "/v1/account", {
    session,
    json: { idToken: await service.google.idToken(claims) },
  });

/** A public orbit summary built at [at], as Core's `orbitSummary` writes one; [artist] tells two apart. */
export const orbitSummary = (at: number, artist = "Ana") => ({
  at,
  orbit: Array.from({ length: 9 }, (_, n) => ({
    recordingKey: `${artist.toLowerCase()} song ${n}`,
    videoId: n % 2 === 0 ? `video${n}` : null,
    title: `Song ${n}`,
    credit: artist,
    album: null,
    albumArtist: artist,
    durationMs: 200_000,
  })),
  taste: {
    songs: [
      ["yt:video0", 3.5],
      [`${artist.toLowerCase()} song 1`, -1],
    ],
    artists: [[artist.toLowerCase(), 2]],
    genres: [["rock", 1.25]],
  },
  disliked: ["yt:video9"],
});

/** How many sessions the database holds. */
export const sessionCount = async (service: Harness): Promise<number> =>
  Number((await service.db.execute("SELECT count(*) AS n FROM sessions")).rows[0]?.n);

/** A favorite row. */
export const favorite = (
  id: string,
  changedAt: number,
  overrides: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> => ({
  id,
  changedAt,
  phoneId: "phone-a",
  deleted: false,
  addedAt: changedAt,
  ...overrides,
});

/** A Hrana statement: its text or the id of a stored one, and its arguments. */
interface HranaStmt {
  readonly sql?: string;
  readonly sql_id?: number;
  readonly args?: readonly HranaArg[];
}

/** When a batch's step runs: by whether earlier steps ran without an error. */
type HranaCondition =
  | { readonly type: "ok"; readonly step: number }
  | { readonly type: "error"; readonly step: number }
  | { readonly type: "not"; readonly cond: HranaCondition }
  | { readonly type: "and"; readonly conds: readonly HranaCondition[] }
  | { readonly type: "or"; readonly conds: readonly HranaCondition[] };

interface HranaRequest {
  readonly type: string;
  readonly stmt?: HranaStmt;
  readonly batch?: {
    readonly steps: readonly {
      readonly condition?: HranaCondition | null;
      readonly stmt: HranaStmt;
    }[];
  };
  readonly sql?: string;
  readonly sql_id?: number;
}

/** A request [fakeTurso] received: its URL, `authorization` header and Hrana body. */
interface TursoCall {
  readonly url: string;
  readonly authorization: string | null;
  readonly body: { readonly baton?: string | null; readonly requests: readonly HranaRequest[] };
}

type HranaArg = { readonly type: string; readonly value?: unknown };

/** A stream of [fakeTurso]: its stored statements and the transaction it's in, if any. */
interface TursoStream {
  readonly sqls: Map<number, string>;
  tx: Transaction | null;
}

const BEGIN_MODES: Readonly<Record<string, "write" | "read" | "deferred">> = {
  "BEGIN IMMEDIATE": "write",
  "BEGIN TRANSACTION READONLY": "read",
  "BEGIN DEFERRED": "deferred",
};

/** How often, and how many ms apart, [fakeTurso] asks again for a write lock another stream holds. */
const BUSY_RETRIES = 200;
const BUSY_WAIT_MS = 5;

const isBusyError = (error: unknown): boolean =>
  /SQLITE_BUSY|database is locked/i.test(
    `${error instanceof Error ? error.message : ""} ${String((error as { code?: unknown }).code)}`,
  );

/**
 * Turso's Hrana over HTTP pipeline (`POST <url>/v2/pipeline`) in front of [db], as a `fetch`:
 * what `tursoDatabase` and `tursoStatements` speak (src/turso.ts). A stream lives from one
 * request to the next by its baton; `BEGIN`, `COMMIT` and `ROLLBACK` become a transaction of
 * [db], and a `BEGIN IMMEDIATE` waits for the write lock as Turso's does. A stream closed inside
 * a transaction rolls it back.
 */
export const fakeTurso = (db: Client) => {
  const calls: TursoCall[] = [];
  const streams = new Map<string, TursoStream>();
  let batons = 0;
  const decode = (arg: HranaArg): string | number | bigint | null => {
    if (arg.type === "null") return null;
    if (arg.type === "integer") return BigInt(String(arg.value));
    if (arg.type === "float") return Number(arg.value);
    if (arg.type === "text") return String(arg.value);
    throw new Error(`a value of type ${arg.type}`);
  };
  const encode = (value: unknown): HranaArg => {
    if (value === null) return { type: "null" };
    if (typeof value === "string") return { type: "text", value };
    if (typeof value === "bigint") return { type: "integer", value: String(value) };
    if (typeof value === "number") {
      return Number.isInteger(value)
        ? { type: "integer", value: String(value) }
        : { type: "float", value };
    }
    throw new Error("a blob");
  };
  const begin = async (mode: "write" | "read" | "deferred"): Promise<Transaction> => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await db.transaction(mode);
      } catch (error) {
        if (attempt >= BUSY_RETRIES || !isBusyError(error)) throw error;
        await new Promise((resolve) => setTimeout(resolve, BUSY_WAIT_MS));
      }
    }
  };
  const run = async (stream: TursoStream, stmt: HranaStmt) => {
    const sql = stmt.sql ?? stream.sqls.get(stmt.sql_id ?? -1);
    if (sql === undefined) throw new Error("no such stored statement");
    const empty = { cols: [], rows: [], affected_row_count: 0, last_insert_rowid: null };
    const mode = BEGIN_MODES[sql];
    if (mode !== undefined) {
      if (stream.tx !== null) throw new Error("cannot start a transaction within a transaction");
      stream.tx = await begin(mode);
      return empty;
    }
    if (sql === "COMMIT" || sql === "ROLLBACK") {
      const tx = stream.tx;
      if (tx === null) throw new Error(`cannot ${sql.toLowerCase()} - no transaction is active`);
      stream.tx = null;
      await (sql === "COMMIT" ? tx.commit() : tx.rollback());
      return empty;
    }
    const result = await (stream.tx ?? db).execute({ sql, args: (stmt.args ?? []).map(decode) });
    return {
      cols: result.columns.map((name, i) => ({ name, decltype: result.columnTypes[i] ?? null })),
      rows: result.rows.map((row) => result.columns.map((_, i) => encode(row[i]))),
      affected_row_count: result.rowsAffected,
      last_insert_rowid: null,
    };
  };
  const failure = (error: unknown) => ({
    message: error instanceof Error ? error.message : String(error),
    code: String((error as { code?: unknown }).code ?? "SQLITE_UNKNOWN"),
  });
  const answer = async (stream: TursoStream, request: HranaRequest) => {
    if (request.type === "store_sql") {
      stream.sqls.set(request.sql_id ?? -1, request.sql ?? "");
      return { type: "store_sql" };
    }
    if (request.type === "execute" && request.stmt !== undefined) {
      return { type: "execute", result: await run(stream, request.stmt) };
    }
    if (request.type === "batch" && request.batch !== undefined) {
      const results: unknown[] = [];
      const errors: unknown[] = [];
      const holds = (condition: HranaCondition): boolean => {
        if (condition.type === "ok") return (results[condition.step] ?? null) !== null;
        if (condition.type === "error") return (errors[condition.step] ?? null) !== null;
        if (condition.type === "not") return !holds(condition.cond);
        if (condition.type === "and") return condition.conds.every(holds);
        return condition.conds.some(holds);
      };
      for (const step of request.batch.steps) {
        let result: unknown = null;
        let error: unknown = null;
        if (step.condition === undefined || step.condition === null || holds(step.condition)) {
          try {
            result = await run(stream, step.stmt);
          } catch (thrown) {
            error = failure(thrown);
          }
        }
        results.push(result);
        errors.push(error);
      }
      return { type: "batch", result: { step_results: results, step_errors: errors } };
    }
    throw new Error(`unknown request ${request.type}`);
  };
  const fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    const body = (await request.json()) as TursoCall["body"];
    calls.push({ url: request.url, authorization: request.headers.get("authorization"), body });
    if (request.method !== "POST" || !request.url.endsWith("/v2/pipeline")) {
      return new Response("not found", { status: 404 });
    }
    const asked = body.baton ?? null;
    const held = asked === null ? undefined : streams.get(asked);
    if (asked !== null && held === undefined) {
      return new Response("no such stream", { status: 400 });
    }
    if (asked !== null) streams.delete(asked);
    const stream: TursoStream = held ?? { sqls: new Map(), tx: null };
    let closed = false;
    const results = [];
    for (const step of body.requests) {
      if (step.type === "close") {
        closed = true;
        results.push({ type: "ok", response: { type: "close" } });
        continue;
      }
      try {
        results.push({ type: "ok", response: await answer(stream, step) });
      } catch (error) {
        results.push({ type: "error", error: failure(error) });
      }
    }
    let baton: string | null = null;
    if (closed) {
      // As Turso: what a closed stream left uncommitted is rolled back.
      stream.tx?.close();
      stream.tx = null;
    } else {
      baton = `baton-${++batons}`;
      streams.set(baton, stream);
    }
    return Response.json({ baton, base_url: null, results });
  };
  return {
    fetch: fetch as typeof globalThis.fetch,
    calls,
    /** How many streams are open: each is one a `tursoDatabase` transaction hasn't ended. */
    openStreams: () => streams.size,
  };
};
