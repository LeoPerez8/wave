/**
 * The sync service's routes (docs/spec.md, "Wave account and sync"). The
 * Worker (`worker.ts`) builds it from its env; the tests build it over a
 * local libSQL database, reached as the Worker reaches Turso, and a fake Google. The request and response shapes
 * are in `apps/sync/README.md`.
 *
 * No route logs a request, a session token or an ID token.
 */

import type { Client, Transaction } from "./turso.ts";
import {
  accountName,
  accountPhotoUrl,
  geniusUpstreamUrl,
  importUpdatePassSigningKey,
  isLookApplierId,
  issueUpdatePass,
  type LookApplier,
  parseListeningStart,
  parseOrbitSummary,
  sha256Hex,
  showsParams,
  ticketmasterUpstreamUrl,
} from "@wave/core";
import {
  type CollaborationRefusal,
  collaborationMembers,
  endCollaboration,
  leaveCollaboration,
  makeCollaboration,
  removeMember,
} from "./collaborations.ts";
import { searchAccounts } from "./accountSearch.ts";
import { type GoogleKeys, googleKeys, verifyGoogleIdToken } from "./google.ts";
import {
  type InviteRefusal,
  acceptInvite,
  cancelInvite,
  declineInvite,
  receivedInvites,
  sendInvite,
  sentInvites,
} from "./invites.ts";
import { type SyncLimitName, type SyncLimits, SYNC_LIMITS } from "./limits.ts";
import {
  type Upstream,
  type UpstreamRequest,
  askUpstream,
  cachedAnswer,
  keepAnswer,
  proxiedAnswer,
  timedFetch,
} from "./proxy.ts";
import { galleryOffset, gallerySort, listGallery, recordApply } from "./looksGallery.ts";
import { keepListening, servedListening } from "./listening.ts";
import { keepOrbit, removeOrbit, servedOrbits } from "./orbits.ts";
import { SESSION_UNUSED_MS } from "./sessions.ts";
import { type ShowSecrets, showSources, lookupShows, followedCalendar } from "./shows.ts";
import {
  type PushBatch,
  inWriteTransaction,
  deleteAccount,
  pullPlaylistRows,
  pullRows,
  pushPlaylistRows,
  pushRows,
} from "./store.ts";
import { type IncomingRow, type SyncTable, InvalidRow, SYNC_TABLES, parseRow } from "./tables.ts";

/**
 * Counts a call against a key and says whether it's within the limit: the
 * Worker's rate limiting binding, or a stand-in in the tests.
 */
export interface RateLimiter {
  readonly limit: (options: { readonly key: string }) => Promise<{ readonly success: boolean }>;
}

/** A provider the service asks for phones: the Worker's key for it and its per-account limiter. */
export interface ProviderAccess {
  readonly token: string;
  /** Counts each account's requests to the provider's routes per minute. */
  readonly limiter: RateLimiter;
}

/**
 * The R2 bucket the app logs go in (`wave-logs`, bound as `LOGS`): only what the service uses
 * of R2's binding.
 */
export interface LogBucket {
  readonly put: (
    key: string,
    value: Uint8Array,
    options?: { readonly httpMetadata?: { readonly contentType?: string } },
  ) => Promise<unknown>;
  readonly list: (options: { readonly prefix: string; readonly cursor?: string }) => Promise<{
    readonly objects: readonly { readonly key: string }[];
    readonly truncated: boolean;
    readonly cursor?: string;
  }>;
  readonly delete: (keys: string[]) => Promise<void>;
}

export interface SyncServiceOptions {
  readonly db: Client;
  /** The sync Worker's Ed25519 private key for update passes. */
  readonly updatePassSigningKey?: string;
  /** Counts every request by address (`maxRequestsPerAddressPerMinute`). */
  readonly addressLimiter: RateLimiter;
  /** Counts failed session lookups by address (`maxFailedLookupsPerAddressPerMinute`). */
  readonly failedLookupLimiter: RateLimiter;
  /** Wave's web OAuth client id, used by the phone. */
  readonly googleClientId: string;
  /** Optional Desktop OAuth client id, configured on the Worker. */
  readonly googleDesktopClientId?: string;
  /** Emails that may sign in, separated by commas; unset or empty lets anyone in. */
  readonly allowedEmails?: string;
  /** How Google's keys are fetched (the Worker's `fetch`). */
  readonly fetch?: typeof fetch;
  /** Google's keys, when kept across requests (the Worker keeps them per isolate). */
  readonly googleKeys?: GoogleKeys;
  readonly now?: () => number;
  readonly limits?: SyncLimits;
  /** How many rows a pull answers at most. */
  readonly pullPageSize?: number;
  /** Where the counts of refused requests go (`console.warn` by default). */
  readonly log?: (message: string) => void;
  /** Where an unexpected failure goes (`console.error` by default). */
  readonly logError?: (message: string) => void;
  /** What's kept across requests (the Worker keeps it per isolate); a fresh one by default. */
  readonly memory?: ServiceMemory;
  /** How the provider routes reach providers and the cache; `timedFetch` with no cache by default. */
  readonly upstream?: Upstream;
  /** Genius (`GENIUS_ACCESS_TOKEN`, `maxGeniusRequestsPerMinute`); without it the Genius routes answer 503. */
  readonly genius?: ProviderAccess;
  /**
   * Ticketmaster (`TICKETMASTER_API_KEY`, `maxTicketmasterRequestsPerMinute`);
   * without it the Ticketmaster routes answer 503.
   */
  readonly ticketmaster?: ProviderAccess;
  readonly shows?: ShowSecrets;
  /** Waits [ms] for a provider's turn (`setTimeout` by default). */
  readonly wait?: (ms: number) => Promise<void>;
  /** Where app logs go (`LOGS`); without it `POST /v1/logs` answers 503. */
  readonly logBucket?: LogBucket;
}

/**
 * What the service keeps between requests: the addresses held back after
 * failed session lookups, the refusals not yet logged, and when each paced
 * provider may next be asked.
 */
export interface ServiceMemory {
  /** By address key, when it may look up sessions again. */
  readonly heldAddresses: Map<string, number>;
  readonly refusals: Map<Refusal, number>;
  loggedAt: number;
  /** By provider name, the earliest moment its next request may start. */
  readonly upstreamTurns: Map<string, number>;
}

export const serviceMemory = (): ServiceMemory => ({
  heldAddresses: new Map(),
  refusals: new Map(),
  loggedAt: -Infinity,
  upstreamTurns: new Map(),
});

/** How long ago Google may have issued the ID token that confirms deleting an account. */
const REAUTHENTICATION_MAX_AGE_MS = 5 * 60_000;

/** The window `maxNewAccountsPerDay` counts in. */
const DAY_MS = 86_400_000;

/**
 * How many rows a pull answers at most, by default. Timed on Cloudflare (#2070), a page of 200
 * playlist entries took up to 10 ms of CPU, of 100 up to 6 ms, and of 50 at most 3 ms in any
 * table. Apps pull while `more` is set, whatever the size.
 */
const PULL_PAGE_SIZE = 50;

/** How long a Genius answer is kept for other phones. */
const GENIUS_TTL_SECONDS = 24 * 60 * 60;

/**
 * How long a Ticketmaster answer is kept for other phones: Home's show check
 * runs every 12 hours, and Ticketmaster's terms want event content gone
 * within 24 hours of a removal.
 */
const TICKETMASTER_TTL_SECONDS = 12 * 60 * 60;

/**
 * How far apart Ticketmaster's requests start, from one isolate: its key
 * takes about 5 a second, from every phone together.
 */
const TICKETMASTER_SPACING_MS = 250;

/** How long a request may wait for its turn with a paced provider before it answers 503 `busy`. */
const MAX_TURN_WAIT_MS = 5_000;

export type SyncService = (request: Request) => Promise<Response>;

/** What a route gets. */
interface RouteContext {
  readonly request: Request;
  readonly url: URL;
  /** A SHA-256 of the address the request came from, when Cloudflare names it. */
  readonly addressKey: string | null;
}

/** The session a request was made with. */
interface Session {
  readonly accountId: string;
  readonly tokenHash: string;
}

/** A push body checked against the tables: `{ "<table>": [rows] }`, every table optional. */
const parsePush = (body: unknown): PushBatch => {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw failure(400, "bad_request");
  }
  const batch = new Map<SyncTable, readonly IncomingRow[]>();
  for (const [name, rows] of Object.entries(body)) {
    const table = SYNC_TABLES.find((candidate) => candidate.name === name);
    if (table === undefined || !Array.isArray(rows)) throw invalid(`${name} isn't a table`);
    try {
      batch.set(
        table,
        rows.map((row: unknown, i) => parseRow(table, row, `${name}[${i}]`)),
      );
    } catch (error) {
      if (error instanceof InvalidRow) throw invalid(error.message);
      throw error;
    }
  }
  return batch;
};

type Route = (context: RouteContext) => Promise<Response>;

/** An answer that ends the request early, thrown from deep inside a route. */
class Answer extends Error {
  readonly response: Response;
  constructor(response: Response) {
    super("answer");
    this.response = response;
  }
}

const json = (body: unknown, status = 200, headers?: HeadersInit): Response =>
  Response.json(body, { status, ...(headers === undefined ? {} : { headers }) });

const failure = (status: number, error: string): Answer => new Answer(json({ error }, status));

/** A 400 that says which part of the body is wrong (`songs[3].durationMs is missing`). */
const invalid = (detail: string): Answer => new Answer(json({ error: "bad_request", detail }, 400));

const overLimit = (limit: SyncLimitName, status = 413): Answer =>
  new Answer(json({ error: "limit", limit }, status));

/** A 429 past a per-minute rate at [at], whose `Retry-After` is the seconds left in that minute. */
const tooMany = (limit: SyncLimitName, at: number): Answer =>
  new Answer(
    json({ error: "limit", limit }, 429, {
      "retry-after": String(Math.ceil((60_000 - (at % 60_000)) / 1000)),
    }),
  );

/** Why a request was refused before reaching a route, in the order the log lists them. */
const REFUSALS = [
  "malformed_token",
  "unknown_session",
  "held_address",
  "address_limit",
  "push_too_large",
] as const;

type Refusal = (typeof REFUSALS)[number];

/** Where an account's app logs start in the log bucket: `logs/<account id>/`. */
const logPrefix = (accountId: string): string => `logs/${accountId}/`;

/** An upload's key: `logs/<account id>/<UTC date>/<UTC time>-<random>.log.gz`, in time order. */
const logKey = (accountId: string, at: number): string => {
  const iso = new Date(at).toISOString();
  const random = Array.from(crypto.getRandomValues(new Uint8Array(4)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${logPrefix(accountId)}${iso.slice(0, 10)}/${iso.slice(11, 23).replaceAll(":", "-")}-${random}.log.gz`;
};

/**
 * The request's body, read only until it passes [max] bytes (then null, and the rest is left
 * unread). Nothing of it is decoded.
 */
const readCapped = async (request: Request, max: number): Promise<Uint8Array | null> => {
  if (request.body === null) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  if (chunks.length === 1 && chunks[0] !== undefined) return chunks[0];
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
};

/** The longest invite search query, in UTF-16 units: longer than any name the service keeps. */
const MAX_SEARCH_QUERY = 200;

/** What `POST /v1/session` gives: base64url of 32 random bytes. */
const SESSION_TOKEN = /^[A-Za-z0-9_-]{43}$/;

const base64url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");

const parseAllowlist = (value: string | undefined): ReadonlySet<string> | null => {
  const emails = (value ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter((email) => email !== "");
  return emails.length === 0 ? null : new Set(emails);
};

export const createSyncService = (options: SyncServiceOptions): SyncService => {
  const { db } = options;
  const now = options.now ?? Date.now;
  const limits = options.limits ?? SYNC_LIMITS;
  const pullPageSize = options.pullPageSize ?? PULL_PAGE_SIZE;
  const keys = options.googleKeys ?? googleKeys(options.fetch ?? fetch, now);
  const clientIds = [options.googleClientId, options.googleDesktopClientId]
    .map((id) => id?.trim())
    .filter((id): id is string => id !== undefined && id !== "");
  const allowlist = parseAllowlist(options.allowedEmails);
  const log = options.log ?? ((message: string) => console.warn(message));
  const logError = options.logError ?? ((message: string) => console.error(message));
  const memory = options.memory ?? serviceMemory();
  const { heldAddresses, refusals } = memory;

  /**
   * Counts a refusal, logging the counts when a minute has passed since the
   * last line, so a flood doesn't flood the log.
   */
  const refused = (refusal: Refusal): void => {
    refusals.set(refusal, (refusals.get(refusal) ?? 0) + 1);
    const at = now();
    if (at - memory.loggedAt < 60_000) return;
    memory.loggedAt = at;
    const counts = REFUSALS.filter((name) => refusals.has(name)).map(
      (name) => `${name}=${refusals.get(name)}`,
    );
    refusals.clear();
    log(`sync service refused requests: ${counts.join(", ")}`);
  };

  /** The request's JSON body, refusing one past [limit] (`maxBodyBytes` by default). */
  const readJson = async (
    request: Request,
    limit: "maxBodyBytes" | "maxPushBytes" = "maxBodyBytes",
  ): Promise<unknown> => {
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > limits[limit]) throw overLimit(limit);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (bytes.byteLength > limits[limit]) throw overLimit(limit);
    try {
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw failure(400, "bad_request");
    }
  };

  /**
   * Counts a sign-in against [key]'s minute (`sign_in_windows`), refusing with
   * 429 past `maxSignInsPerMinute`, or when [key] is new and the minute
   * already holds `maxSignInKeysPerMinute` keys. Rows of past minutes go as
   * it counts.
   */
  const countSignIn = async (key: string): Promise<void> => {
    const at = now();
    const window = Math.floor(at / 60_000);
    // One transaction: a key already counted always counts on, and a new one
    // is added only below the cap, so two sign-ins can't both take the last place.
    const [, counted] = await db.batch(
      [
        { sql: "DELETE FROM sign_in_windows WHERE window_start <> ?", args: [window] },
        {
          sql: `INSERT INTO sign_in_windows (key, window_start, window_count)
                SELECT ?, ?, 1
                WHERE EXISTS (SELECT 1 FROM sign_in_windows WHERE key = ?)
                   OR (SELECT count(*) FROM sign_in_windows) < ?
                ON CONFLICT (key) DO UPDATE SET window_count = window_count + 1
                RETURNING window_count`,
          args: [key, window, key, limits.maxSignInKeysPerMinute],
        },
      ],
      "write",
    );
    const count = counted?.rows[0]?.window_count;
    if (count === undefined) throw tooMany("maxSignInKeysPerMinute", at);
    if (Number(count) > limits.maxSignInsPerMinute) {
      throw tooMany("maxSignInsPerMinute", at);
    }
  };

  const createSession: Route = async ({ request }) => {
    // Counted before the ID token is checked, so failing ones count too.
    const address = request.headers.get("cf-connecting-ip");
    if (address !== null) await countSignIn(`ip:${await sha256Hex(address)}`);
    const body = await readJson(request);
    const idToken =
      typeof body === "object" && body !== null && "idToken" in body ? body.idToken : undefined;
    if (typeof idToken !== "string") throw failure(400, "bad_request");
    const identity = await verifyGoogleIdToken(idToken, {
      clientIds,
      keys,
      now,
    });
    if (identity === null) throw failure(401, "invalid_id_token");
    if (allowlist !== null && !allowlist.has(identity.email.toLowerCase())) {
      throw failure(403, "not_allowed");
    }
    await countSignIn(`sub:${identity.sub}`);
    const sessionToken = base64url(crypto.getRandomValues(new Uint8Array(32)));
    const at = now();
    // One transaction: the account and session limits are checked where the
    // account and the session are made, so two sign-ins can't both take the
    // last place.
    const [, , , made, held] = await db.batch(
      [
        {
          sql: `DELETE FROM sessions
                WHERE last_used_at <= ?
                  AND account_id IN (SELECT id FROM accounts WHERE google_sub = ?)`,
          args: [at - SESSION_UNUSED_MS, identity.sub],
        },
        {
          // A token without a name leaves the name there is; one without a photo leaves none:
          // the photo was removed on Google, and the initial comes back. From now on the
          // account's photo is the sign-ins', and the name route leaves it.
          sql: `UPDATE accounts SET email = ?, name = coalesce(?, name), photo_url = ?,
                                    photo_from_sign_in = 1
                WHERE google_sub = ?`,
          args: [identity.email, identity.name, identity.photoUrl, identity.sub],
        },
        {
          sql: `INSERT INTO accounts (id, google_sub, email, name, photo_url, photo_from_sign_in,
                                      created_at)
                SELECT ?, ?, ?, ?, ?, 1, ?
                WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE google_sub = ?)
                  AND (SELECT count(*) FROM accounts) < ?
                  AND (SELECT count(*) FROM accounts WHERE created_at > ?) < ?`,
          args: [
            crypto.randomUUID(),
            identity.sub,
            identity.email,
            identity.name,
            identity.photoUrl,
            at,
            identity.sub,
            limits.maxAccounts,
            at - DAY_MS,
            limits.maxNewAccountsPerDay,
          ],
        },
        {
          sql: `INSERT INTO sessions (token_hash, account_id, created_at, last_used_at)
                SELECT ?, id, ?, ? FROM accounts
                WHERE google_sub = ?
                  AND (SELECT count(*) FROM sessions WHERE account_id = accounts.id) < ?`,
          args: [await sha256Hex(sessionToken), at, at, identity.sub, limits.maxSessionsPerAccount],
        },
        {
          sql: `SELECT EXISTS (SELECT 1 FROM accounts WHERE google_sub = ?) AS present,
                       (SELECT name FROM accounts WHERE google_sub = ?) AS name,
                       (SELECT count(*) FROM accounts) AS total,
                       (SELECT min(created_at) FROM accounts WHERE created_at > ?) AS oldest`,
          args: [identity.sub, identity.sub, at - DAY_MS],
        },
      ],
      "write",
    );
    const account = held?.rows[0];
    if (Number(account?.present) !== 1) {
      if (Number(account?.total) >= limits.maxAccounts) throw overLimit("maxAccounts", 403);
      // The day's places come back as the oldest of them turns a day old.
      const wait = Number(account?.oldest ?? at) + DAY_MS - at;
      throw new Answer(
        json({ error: "limit", limit: "maxNewAccountsPerDay" }, 429, {
          "retry-after": String(Math.max(1, Math.ceil(wait / 1000))),
        }),
      );
    }
    // The account's valid sessions stay as they are: none is ended to make room.
    if (made?.rowsAffected !== 1) throw overLimit("maxSessionsPerAccount", 403);
    const name = account?.name;
    return json({
      sessionToken,
      email: identity.email,
      name: typeof name === "string" ? name : null,
    });
  };

  /**
   * Refuses with 429 while [addressKey] is held back: past
   * `maxFailedLookupsPerAddressPerMinute`, checked with no query.
   */
  const refuseIfHeld = (addressKey: string): void => {
    const until = heldAddresses.get(addressKey);
    if (until === undefined) return;
    const at = now();
    if (at >= until) {
      heldAddresses.delete(addressKey);
      return;
    }
    refused("held_address");
    throw new Answer(
      json({ error: "limit", limit: "maxFailedLookupsPerAddressPerMinute" }, 429, {
        "retry-after": String(Math.ceil((until - at) / 1000)),
      }),
    );
  };

  /** Counts a lookup that found no session, holding [addressKey] back once past the limit. */
  const countFailedLookup = async (addressKey: string): Promise<void> => {
    if ((await options.failedLookupLimiter.limit({ key: addressKey })).success) return;
    const at = now();
    for (const [key, until] of heldAddresses) if (at >= until) heldAddresses.delete(key);
    heldAddresses.set(addressKey, at + limits.failedLookupBlockSeconds * 1000);
  };

  /**
   * The session a request's `Authorization: Bearer <token>` names, counting
   * the request against its rate and marking it used. Refuses with 401 when
   * there's none or it went unused for `SESSION_UNUSED_MS` (and deletes it),
   * and with 429 past `maxRequestsPerMinute`.
   */
  const authenticate = async ({ request, addressKey }: RouteContext): Promise<Session> => {
    const match = /^Bearer (\S+)$/.exec(request.headers.get("authorization") ?? "");
    if (match?.[1] === undefined || !SESSION_TOKEN.test(match[1])) {
      refused("malformed_token");
      throw failure(401, "unauthorized");
    }
    if (addressKey !== null) refuseIfHeld(addressKey);
    const tokenHash = await sha256Hex(match[1]);
    const at = now();
    const window = Math.floor(at / 60_000);
    const unusedSince = at - SESSION_UNUSED_MS;
    // One query for a live session. An expired one keeps its last use, so the
    // answer tells it apart, and is deleted below.
    const result = await db.execute({
      sql: `UPDATE sessions
            SET window_count = CASE WHEN window_start = ? THEN window_count + 1 ELSE 1 END,
                window_start = ?,
                last_used_at = CASE WHEN last_used_at > ? THEN ? ELSE last_used_at END
            WHERE token_hash = ?
            RETURNING account_id, window_count, last_used_at`,
      args: [window, window, unusedSince, at, tokenHash],
    });
    const row = result.rows[0];
    if (row === undefined) {
      refused("unknown_session");
      if (addressKey !== null) await countFailedLookup(addressKey);
      throw failure(401, "unauthorized");
    }
    if (Number(row.last_used_at) <= unusedSince) {
      await db.execute({ sql: "DELETE FROM sessions WHERE token_hash = ?", args: [tokenHash] });
      throw failure(401, "unauthorized");
    }
    if (Number(row.window_count) > limits.maxRequestsPerMinute) {
      throw tooMany("maxRequestsPerMinute", at);
    }
    return { accountId: String(row.account_id), tokenHash };
  };

  /** A route that needs a session. */
  const withSession =
    (route: (context: RouteContext, session: Session) => Promise<Response>): Route =>
    async (context) =>
      route(context, await authenticate(context));

  const updatePass = withSession(async () => {
    const headers = { "cache-control": "no-store" };
    const secret = options.updatePassSigningKey?.trim();
    if (secret) {
      try {
        const key = await importUpdatePassSigningKey(secret);
        return json(await issueUpdatePass(key, now()), 200, headers);
      } catch {
        log("sync service: update pass signing failed");
      }
    }
    return json({ pass: null }, 200, headers);
  });

  const endSession = withSession(async (_context, session) => {
    await db.execute({
      sql: "DELETE FROM sessions WHERE token_hash = ?",
      args: [session.tokenHash],
    });
    return new Response(null, { status: 204 });
  });

  /** Sign out everywhere: every session of the account ends, this one too. */
  const endAllSessions = withSession(async (_context, session) => {
    await db.execute({
      sql: "DELETE FROM sessions WHERE account_id = ?",
      args: [session.accountId],
    });
    return new Response(null, { status: 204 });
  });

  const pushSession = withSession(async ({ request }, session) => {
    const result = await pushRows(
      db,
      session.accountId,
      parsePush(await readJson(request, "maxPushBytes")),
      limits,
      now(),
    );
    if ("overLimit" in result) throw overLimit(result.overLimit);
    return json({ accepted: result.accepted, corrected: result.corrected });
  });

  /**
   * `POST /v1/push`. A body declared past `maxPushBytes` is refused first, before the session
   * check reaches the database: no app since #1889 sends one, and reading, parsing and checking
   * an old app's 1,000-row batch cost up to 10 ms of CPU (#2222).
   */
  const pushChanges: Route = async (context) => {
    const declared = Number(context.request.headers.get("content-length") ?? "0");
    if (declared > limits.maxPushBytes) {
      refused("push_too_large");
      throw overLimit("maxPushBytes");
    }
    return pushSession(context);
  };

  const pullChanges = withSession(async ({ url }, session) => {
    const since = url.searchParams.get("since") ?? "0";
    if (!/^\d{1,15}$/.test(since)) throw failure(400, "bad_request");
    const page = await pullRows(db, session.accountId, Number(since), pullPageSize);
    // The rows are JSON already (`pullRows`): the answer is them joined, with what follows.
    const tables = Object.entries(page.rows).map(([name, rows]) => `"${name}":[${rows.join(",")}]`);
    const rest = JSON.stringify({
      cursor: String(page.cursor),
      more: page.more,
      collaborations: page.collaborations,
      endedCollaborations: page.endedCollaborations,
    });
    return new Response(`{${tables.join(",")},${rest.slice(1)}`, {
      headers: { "content-type": "application/json" },
    });
  });

  /** Playlist Timeline is playlist-scoped: access follows the playlist and its membership, not the account pull. */
  // Resolve membership and use its owner in the same snapshot as the history operation.
  const timelineScope = async (tx: Transaction, playlistId: string, accountId: string) => {
    const result = await tx.execute({
      sql: `WITH shared AS (
              SELECT c.owner_id FROM collaborations c JOIN collaboration_members m USING(playlist_id)
              WHERE c.playlist_id=? AND m.account_id=?
            )
            SELECT account_id, EXISTS(SELECT 1 FROM shared) AS member FROM playlists
            WHERE id=? AND deleted=0 AND account_id=coalesce((SELECT owner_id FROM shared),?)`,
      args: [playlistId, accountId, playlistId, accountId],
    });
    const access = result.rows[0];
    if (!access) throw failure(404, "not_found");
    return {
      scope: [String(access.account_id), playlistId],
      entryLimit: Number(access.member)
        ? limits.maxCollaborativeEntries
        : limits.maxPlaylistEntries,
    };
  };

  const timelinePlaylist = (url: URL): string => {
    const playlistId = url.searchParams.get("playlist");
    if (playlistId === null || playlistId.length === 0 || playlistId.length > 16_384)
      throw failure(400, "bad_request");
    return playlistId;
  };

  const readTimeline = withSession(async ({ url }, session) => {
    const playlistId = timelinePlaylist(url);
    const tx = await db.transaction("read");
    try {
      const { scope } = await timelineScope(tx, playlistId, session.accountId);
      if (url.searchParams.has("part")) {
        const sequence = url.searchParams.get("sequence") ?? "";
        const part = url.searchParams.get("part") ?? "";
        if (!/^\d{1,15}$/.test(sequence) || !/^\d{1,5}$/.test(part))
          throw failure(400, "bad_request");
        const result = await tx.execute({
          sql: `SELECT p.songs FROM timeline_actions a JOIN timeline_parts p
              ON p.owner_id=a.owner_id AND p.playlist_id=a.playlist_id AND p.action_id=a.id
              WHERE a.owner_id=? AND a.playlist_id=? AND a.change_no=? AND p.account_id='' AND p.part=?`,
          args: [...scope, Number(sequence), Number(part)],
        });
        if (!result.rows[0]) throw failure(404, "not_found");
        return json(JSON.parse(String(result.rows[0].songs)), 200, { "cache-control": "no-store" });
      }
      const sinceText = url.searchParams.get("since") ?? "0";
      if (!/^\d{1,15}$/.test(sinceText)) throw failure(400, "bad_request");
      const since = Number(sinceText);
      const hiddenText = url.searchParams.get("hiddenSince");
      if (hiddenText !== null && !/^\d{1,15}$/.test(hiddenText)) throw failure(400, "bad_request");
      const hiddenSince = Number(hiddenText);
      const actions = await tx.execute({
        sql: "SELECT id, action, change_no FROM timeline_actions WHERE owner_id=? AND playlist_id = ? AND change_no > ? ORDER BY change_no LIMIT 2",
        args: [...scope, since],
      });
      const page = actions.rows;
      const returned = page.slice(0, 1);
      const cursor = returned.length === 0 ? since : Number(returned[0]?.change_no);
      const moreActions = page.length > returned.length;
      // A phone must store the referenced action before its visibility row (a local foreign key).
      // A since-only phone gets the returned action's own state during replay and the latest
      // bounded snapshot once caught up. New phones drain viewer changes after replay.
      const hiddenLimit = 64;
      const viewer = [...scope, session.accountId];
      const readChanges = async () => {
        const select = `SELECT action_id, hidden, changed_at, phone_id, change_no FROM timeline_hidden
                        WHERE owner_id=? AND playlist_id=? AND account_id=?`;
        if (hiddenText === null) {
          const action = returned[0];
          return (
            await tx.execute(
              action
                ? {
                    sql: `${select} AND action_id=?`,
                    args: [...viewer, String(action.id)],
                  }
                : {
                    sql: `${select} ORDER BY change_no DESC LIMIT ?`,
                    args: [...viewer, hiddenLimit],
                  },
            )
          ).rows;
        }
        if (moreActions) return [];
        return (
          await tx.execute({
            sql: `${select} AND change_no>? ORDER BY change_no LIMIT ?`,
            args: [...viewer, hiddenSince, hiddenLimit + 1],
          })
        ).rows;
      };
      const changes = await readChanges();
      const hidden = changes.slice(0, hiddenLimit);
      return json(
        {
          actions: returned.map((row) => {
            const action = JSON.parse(String(row.action)) as Record<string, unknown>;
            return { ...action, sequence: Number(row.change_no) };
          }),
          cursor: String(cursor),
          more: moreActions || changes.length > hiddenLimit,
          ...(hiddenText === null
            ? {}
            : { hiddenCursor: String(hidden.at(-1)?.change_no ?? hiddenSince) }),
          hidden: hidden.map((row) => ({
            actionId: String(row.action_id),
            hidden: Number(row.hidden) === 1,
            changedAt: Number(row.changed_at),
            phoneId: String(row.phone_id),
          })),
        },
        200,
        { "cache-control": "no-store" },
      );
    } finally {
      tx.close();
    }
  });

  const writeTimeline = withSession(async ({ request, url }, session) => {
    const playlistId = timelinePlaylist(url);
    const body = await readJson(request);
    if (typeof body !== "object" || body === null || Array.isArray(body))
      throw failure(400, "bad_request");
    return inWriteTransaction(db, async (tx) => {
      const { scope, entryLimit } = await timelineScope(tx, playlistId, session.accountId);
      const envelope = body as Record<string, unknown>;
      const action = envelope.fragment ?? envelope.action;
      if (typeof action === "object" && action !== null && !Array.isArray(action)) {
        const row = action as Record<string, unknown>;
        if (
          typeof row.id !== "string" ||
          row.id.length === 0 ||
          row.id.length > 256 ||
          !Number.isSafeInteger(row.at) ||
          !["baseline", "add", "remove", "move", "recover", "legacy"].includes(String(row.kind)) ||
          typeof row.complete !== "boolean" ||
          !Array.isArray(row.before) ||
          !Array.isArray(row.after) ||
          row.before.length > entryLimit ||
          row.after.length > entryLimit
        )
          throw failure(400, "bad_request");
        for (const side of [row.before, row.after]) {
          for (const song of side) {
            if (
              typeof song !== "object" ||
              song === null ||
              Array.isArray(song) ||
              JSON.stringify(song).length > 16_384
            )
              throw failure(400, "bad_request");
          }
        }
        const accountId = session.accountId;
        const id = row.id;
        const before = row.before,
          after = row.after;
        const header = {
          id,
          at: row.at,
          kind: String(row.kind),
          complete: row.complete,
          authorId: accountId,
        };
        const stored = await tx.execute({
          sql: "SELECT action, change_no FROM timeline_actions WHERE owner_id=? AND playlist_id = ? AND id = ?",
          args: [...scope, id],
        });
        const existing = stored.rows[0];
        if (existing)
          return json({
            action: {
              ...JSON.parse(String(existing.action)),
              sequence: Number(existing.change_no),
            },
          });
        let canonical: string;
        if (envelope.fragment !== undefined) {
          const part = Number(envelope.part),
            parts = Number(envelope.parts);
          if (
            part !== envelope.part ||
            parts !== envelope.parts ||
            !Number.isInteger(part) ||
            !Number.isInteger(parts) ||
            parts < 2 ||
            parts > 20000 ||
            part < 0 ||
            part >= parts ||
            before.length + after.length === 0
          )
            throw failure(400, "bad_request");
          const songs = JSON.stringify({ before, after });
          if (new TextEncoder().encode(songs).length > 524288) throw failure(413, "too_large");
          canonical = JSON.stringify({ ...header, parts });
          const key = [...scope, id, accountId];
          const upload = part === 0 ? crypto.randomUUID() : envelope.upload;
          if (typeof upload !== "string") throw failure(400, "bad_request");
          let beforeCount = before.length,
            afterCount = after.length;
          if (part === 0) {
            await tx.execute({
              sql: "DELETE FROM timeline_parts WHERE owner_id=? AND playlist_id=? AND action_id=? AND account_id=?",
              args: key,
            });
          } else {
            const previous = await tx.execute({
              sql: `SELECT before_count,after_count FROM timeline_parts
                   WHERE owner_id=? AND playlist_id=? AND action_id=? AND account_id=? AND part=? AND upload=? AND header=?`,
              args: [...key, part - 1, upload, canonical],
            });
            const counts = previous.rows[0];
            if (!counts) throw failure(400, "bad_request");
            beforeCount += Number(counts.before_count);
            afterCount += Number(counts.after_count);
            if (beforeCount > entryLimit || afterCount > entryLimit)
              throw failure(400, "bad_request");
          }
          // Each row carries cumulative counts so validating a later part reads only its predecessor.
          await tx.execute({
            sql: `INSERT INTO timeline_parts
                 (owner_id,playlist_id,action_id,account_id,part,upload,header,before_count,after_count,songs)
                 VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT (owner_id,playlist_id,action_id,account_id,part) DO NOTHING`,
            args: [...key, part, upload, canonical, beforeCount, afterCount, songs],
          });
          if (part + 1 < parts) return json({ upload }, 202);
          // Only the winning upload becomes readable, atomically with its cursor and manifest.
          await tx.execute({
            sql: "UPDATE timeline_parts SET account_id='' WHERE owner_id=? AND playlist_id=? AND action_id=? AND account_id=?",
            args: key,
          });
        } else {
          canonical = JSON.stringify({ ...header, before, after });
        }
        await tx.batch([
          {
            sql: "DELETE FROM timeline_parts WHERE owner_id=? AND playlist_id=? AND action_id=? AND account_id<>''",
            args: [...scope, id],
          },
          {
            sql: `INSERT INTO timeline_sequences (owner_id,playlist_id,change_no) VALUES (?,?,1)
                ON CONFLICT (owner_id,playlist_id) DO UPDATE SET change_no=change_no+1`,
            args: scope,
          },
          {
            sql: `INSERT INTO timeline_actions (owner_id,playlist_id,id,action,change_no)
                SELECT ?,?,?,?,change_no FROM timeline_sequences WHERE owner_id=? AND playlist_id=?`,
            args: [...scope, id, canonical, ...scope],
          },
        ]);
        const result = await tx.execute({
          sql: "SELECT change_no FROM timeline_sequences WHERE owner_id=? AND playlist_id=?",
          args: scope,
        });
        return json({
          action: { ...JSON.parse(canonical), sequence: Number(result.rows[0]?.change_no) },
        });
      }
      const hidden = (body as Record<string, unknown>).hidden;
      const actionId = (body as Record<string, unknown>).actionId;
      const changedAt = (body as Record<string, unknown>).changedAt;
      const phoneId = (body as Record<string, unknown>).phoneId;
      if (
        typeof actionId !== "string" ||
        typeof hidden !== "boolean" ||
        !Number.isSafeInteger(changedAt) ||
        typeof phoneId !== "string" ||
        phoneId.length === 0 ||
        phoneId.length > 256
      )
        throw failure(400, "bad_request");
      const exists = await tx.execute({
        sql: "SELECT 1 AS found FROM timeline_actions WHERE owner_id=? AND playlist_id = ? AND id = ?",
        args: [...scope, actionId],
      });
      if (exists.rows.length === 0) throw failure(404, "not_found");
      await tx.execute({
        sql: `INSERT INTO timeline_hidden (owner_id,playlist_id, action_id, account_id, hidden, changed_at, phone_id, change_no)
            VALUES (?, ?, ?, ?, ?, ?, ?, (SELECT coalesce(max(change_no),0)+1 FROM timeline_hidden WHERE owner_id=? AND playlist_id=? AND account_id=?)) ON CONFLICT (owner_id,playlist_id, action_id, account_id) DO UPDATE SET
            change_no = excluded.change_no, hidden = excluded.hidden, changed_at = excluded.changed_at, phone_id = excluded.phone_id
            WHERE excluded.changed_at > timeline_hidden.changed_at
               OR (excluded.changed_at = timeline_hidden.changed_at
                   AND excluded.phone_id > timeline_hidden.phone_id)`,
        args: [
          ...scope,
          actionId,
          session.accountId,
          hidden ? 1 : 0,
          changedAt as number,
          phoneId,
          ...scope,
          session.accountId,
        ],
      });
      return new Response(null, { status: 204 });
    });
  });

  /**
   * Deletes every app log [accountId] uploaded: lists the first page, deletes it and lists again
   * until none is left, so no deletion moves a cursor past objects not yet listed.
   */
  const deleteLogs = async (accountId: string): Promise<void> => {
    const bucket = options.logBucket;
    if (bucket === undefined) return;
    for (;;) {
      const page = await bucket.list({ prefix: logPrefix(accountId) });
      const keys = page.objects.map((object) => object.key);
      if (keys.length === 0) return;
      await bucket.delete(keys);
    }
  };

  /**
   * Counts [bytes] of app log toward [accountId]'s UTC day (`log_usage`, one upsert), refusing
   * with 429 past `maxLogBytesPerDay` without counting them, until the next day.
   */
  const countLogBytes = async (accountId: string, bytes: number): Promise<void> => {
    const at = now();
    const day = Math.floor(at / DAY_MS);
    const result = await db.execute({
      sql: `INSERT INTO log_usage (account_id, day, bytes) VALUES (?, ?, ?)
            ON CONFLICT (account_id) DO UPDATE SET
              bytes = CASE WHEN day = excluded.day THEN bytes + excluded.bytes ELSE excluded.bytes END,
              day = excluded.day
            WHERE day <> excluded.day OR bytes + excluded.bytes <= ?
            RETURNING bytes`,
      args: [accountId, day, bytes, limits.maxLogBytesPerDay],
    });
    if (result.rows.length === 0 || bytes > limits.maxLogBytesPerDay) {
      throw new Answer(
        json({ error: "limit", limit: "maxLogBytesPerDay" }, 429, {
          "retry-after": String(Math.ceil(((day + 1) * DAY_MS - at) / 1000)),
        }),
      );
    }
  };

  /**
   * `POST /v1/logs`: a gzip of the app log's newest entries (`application/gzip`, no
   * `Content-Encoding`, so nothing in front of the Worker inflates it). The body is measured and
   * stored as it came, never decompressed or parsed: the route costs the Worker a session
   * lookup, one upsert and one R2 write.
   */
  const uploadLog = withSession(async ({ request }, session) => {
    const bucket = options.logBucket;
    if (bucket === undefined) throw failure(503, "unavailable");
    const type = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
    if (type !== "application/gzip" || request.headers.has("content-encoding")) {
      throw failure(400, "bad_request");
    }
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > limits.maxLogBytesPerRequest) throw overLimit("maxLogBytesPerRequest");
    const body = await readCapped(request, limits.maxLogBytesPerRequest);
    if (body === null) throw overLimit("maxLogBytesPerRequest");
    if (body.byteLength === 0) throw failure(400, "bad_request");
    await countLogBytes(session.accountId, body.byteLength);
    await bucket.put(logKey(session.accountId, now()), body, {
      httpMetadata: { contentType: "application/gzip" },
    });
    return new Response(null, { status: 204 });
  });

  /**
   * Deleting the account needs, besides the session, a Google ID token issued
   * in the last 5 minutes for the account's own Google subject.
   */
  const removeAccount = withSession(async ({ request }, session) => {
    let body: unknown = null;
    try {
      body = await readJson(request);
    } catch (error) {
      if (!(error instanceof Answer) || error.response.status !== 400) throw error;
    }
    const idToken =
      typeof body === "object" && body !== null && "idToken" in body ? body.idToken : undefined;
    if (typeof idToken !== "string") throw failure(401, "id_token_required");
    const identity = await verifyGoogleIdToken(idToken, {
      clientIds,
      keys,
      now,
    });
    const account = await db.execute({
      sql: "SELECT google_sub FROM accounts WHERE id = ?",
      args: [session.accountId],
    });
    if (
      identity === null ||
      identity.issuedAt === null ||
      now() - identity.issuedAt > REAUTHENTICATION_MAX_AGE_MS ||
      identity.sub !== account.rows[0]?.google_sub
    ) {
      throw failure(401, "invalid_id_token");
    }
    // The logs go first: a failure leaves the account, so deleting it again finishes the job.
    await deleteLogs(session.accountId);
    await deleteAccount(db, session.accountId);
    return new Response(null, { status: 204 });
  });

  /** A request's JSON body by field: undefined for a field it lacks or a body that isn't an object. */
  const bodyFields = async (request: Request): Promise<(key: string) => unknown> => {
    const body = await readJson(request);
    return (key) =>
      typeof body === "object" && body !== null && key in body
        ? (body as Record<string, unknown>)[key]
        : undefined;
  };

  /**
   * Keeps the body's name and photo for the session's account, as a sign-in keeps the ID
   * token's: an app that signed in before they were kept sends them each time it starts. Each
   * is accepted when Core accepts it (`accountName`, `accountPhotoUrl`), and a body with
   * neither accepted answers 400 and stores nothing. An accepted photo is stored only while the
   * account hasn't signed in since photos were kept: after that the sign-ins' photo is newer,
   * and the app's is ignored with the same 204.
   */
  const putAccountName = withSession(async ({ request }, session) => {
    const field = await bodyFields(request);
    const name = accountName(field("name"));
    const photoUrl = accountPhotoUrl(field("photoUrl"));
    if (name === null && photoUrl === null) throw failure(400, "bad_request");
    await db.execute({
      sql: `UPDATE accounts
            SET name = coalesce(?, name),
                photo_url = CASE WHEN photo_from_sign_in = 0 THEN coalesce(?, photo_url)
                                 ELSE photo_url END
            WHERE id = ?`,
      args: [name, photoUrl, session.accountId],
    });
    return new Response(null, { status: 204 });
  });

  /** The query's `playlist`: the id of the playlist a collaboration route is about. */
  const playlistAsked = (url: URL): string => {
    const playlistId = url.searchParams.get("playlist");
    if (playlistId === null || playlistId === "") throw failure(400, "bad_request");
    return playlistId;
  };

  /** The playlist id a request's JSON body names as `playlistId`; a 400 without one. */
  const playlistInBody = async (request: Request): Promise<string> => {
    const playlistId = (await bodyFields(request))("playlistId");
    if (typeof playlistId !== "string" || playlistId === "") throw failure(400, "bad_request");
    return playlistId;
  };

  /** A 204, or what a refusal answers: 403, and 404 for an account to remove that isn't in the playlist. */
  const settled = (refusal: CollaborationRefusal | null): Response => {
    if (refusal === null) return new Response(null, { status: 204 });
    throw failure(refusal === "not_found" ? 404 : 403, refusal);
  };

  /** Makes a playlist of the session's account collaborative; the account is its owner. */
  const makeCollaborative = withSession(async ({ request }, session) => {
    const playlistId = await playlistInBody(request);
    const made = await makeCollaboration(db, playlistId, session.accountId, now());
    if (made === "no_playlist") throw failure(404, "not_found");
    if (made === "taken") throw failure(409, "taken");
    return json(made);
  });

  const endCollaborative = withSession(async ({ url }, session) =>
    settled(await endCollaboration(db, playlistAsked(url), session.accountId, now())),
  );

  const listMembers = withSession(async ({ url }, session) => {
    const collaboration = await collaborationMembers(db, playlistAsked(url), session.accountId);
    if (collaboration === "not_member") throw failure(403, "not_member");
    return json(collaboration);
  });

  const removeOneMember = withSession(async ({ url }, session) => {
    const memberId = url.searchParams.get("account");
    if (memberId === null || memberId === "") throw failure(400, "bad_request");
    return settled(await removeMember(db, playlistAsked(url), session.accountId, memberId, now()));
  });

  /** A member's push of one collaborative playlist's row and entries (`pushPlaylistRows`). */
  const pushPlaylist = withSession(async ({ request, url }, session) => {
    const playlistId = playlistAsked(url);
    const result = await pushPlaylistRows(
      db,
      playlistId,
      session.accountId,
      parsePush(await readJson(request)),
      limits,
      now(),
    );
    if ("invalid" in result) throw invalid(result.invalid);
    if ("refused" in result) throw failure(403, result.refused);
    if ("overLimit" in result) throw overLimit(result.overLimit);
    return json({ accepted: result.accepted, corrected: result.corrected });
  });

  /** A member's pull of one collaborative playlist, after the cursor the last one gave. */
  const pullPlaylist = withSession(async ({ url }, session) => {
    const playlistId = playlistAsked(url);
    // A cursor is the owner's change number and the owner it is of (one from before names none).
    const since = /^(\d{1,15})(?:_([0-9A-Za-z-]{1,64}))?$/.exec(
      url.searchParams.get("since") ?? "0",
    );
    if (since === null) throw failure(400, "bad_request");
    const page = await pullPlaylistRows(
      db,
      playlistId,
      session.accountId,
      Number(since[1]),
      since[2] ?? null,
      pullPageSize,
    );
    if (page === null) throw failure(403, "not_member");
    return json({ ...page.rows, cursor: `${page.cursor}_${page.ownerId}`, more: page.more });
  });

  const leaveCollaborative = withSession(async ({ url }, session) =>
    settled(await leaveCollaboration(db, playlistAsked(url), session.accountId, now())),
  );

  /** What an invite route answers when it's refused, by its status. */
  const INVITE_REFUSAL_STATUS: Readonly<Record<InviteRefusal, number>> = {
    not_member: 403,
    not_inviter: 403,
    not_found: 404,
    no_invite: 404,
    already_member: 409,
    already_invited: 409,
  };

  /** A 204, or the refusal's answer. */
  const inviteSettled = (refusal: InviteRefusal | null): Response => {
    if (refusal === null) return new Response(null, { status: 204 });
    throw failure(INVITE_REFUSAL_STATUS[refusal], refusal);
  };

  /** The query's `account`: the account an invite route is about. */
  const accountAsked = (url: URL): string => {
    const accountId = url.searchParams.get("account");
    if (accountId === null || accountId === "") throw failure(400, "bad_request");
    return accountId;
  };

  /** Any member invites the account `accountId` to the playlist `playlistId`. */
  const sendOneInvite = withSession(async ({ request }, session) => {
    const field = await bodyFields(request);
    const playlistId = field("playlistId");
    const accountId = field("accountId");
    if (typeof playlistId !== "string" || playlistId === "") throw failure(400, "bad_request");
    if (typeof accountId !== "string" || accountId === "") throw failure(400, "bad_request");
    return inviteSettled(await sendInvite(db, playlistId, session.accountId, accountId, now()));
  });

  /** The member who sent an invite, or the owner, cancels it. */
  const cancelOneInvite = withSession(async ({ url }, session) =>
    inviteSettled(await cancelInvite(db, playlistAsked(url), session.accountId, accountAsked(url))),
  );

  /** The playlist's pending invites, for its members. */
  const listSentInvites = withSession(async ({ url }, session) => {
    const invites = await sentInvites(db, playlistAsked(url), session.accountId);
    if (invites === "not_member") throw failure(403, "not_member");
    return json({ invites });
  });

  /** The session's account's pending invites, each with its playlist's preview. */
  const listReceivedInvites = withSession(async (_context, session) =>
    json({ invites: await receivedInvites(db, session.accountId) }),
  );

  /** Joins the playlist of the session's account's invite; answers its collaboration. */
  const acceptOneInvite = withSession(async ({ request }, session) => {
    const joined = await acceptInvite(db, await playlistInBody(request), session.accountId, now());
    if (joined === "no_invite") throw failure(404, "no_invite");
    return json(joined);
  });

  /** Declines the session's account's invite; no one is told. */
  const declineOneInvite = withSession(async ({ request }, session) =>
    inviteSettled(await declineInvite(db, await playlistInBody(request), session.accountId)),
  );

  /** The invite search: other accounts by any part of their name, never their email. */
  const findAccounts = withSession(async ({ url }, session) => {
    const query = url.searchParams.get("q") ?? "";
    if (query.length > MAX_SEARCH_QUERY) throw failure(400, "bad_request");
    return json({ accounts: await searchAccounts(db, query, session.accountId) });
  });

  const upstream: Upstream = options.upstream ?? { fetch: timedFetch, cache: null };
  const sources = showSources(options.shows ?? {});

  /**
   * Counts one of [accountId]'s requests on its `upstream_usage` [row] today
   * (UTC), refusing with 429 past [limit] until the next day.
   */
  const countUpstream = async (
    accountId: string,
    row: string,
    limit: SyncLimitName,
  ): Promise<void> => {
    const at = now();
    const day = Math.floor(at / DAY_MS);
    const result = await db.execute({
      sql: `INSERT INTO upstream_usage (account_id, upstream, day, count) VALUES (?, ?, ?, 1)
            ON CONFLICT (account_id, upstream) DO UPDATE SET
              count = CASE WHEN day = excluded.day THEN count + 1 ELSE 1 END,
              day = excluded.day
            RETURNING count`,
      args: [accountId, row, day],
    });
    if (Number(result.rows[0]?.count) > limits[limit]) {
      throw new Answer(
        json({ error: "limit", limit }, 429, {
          "retry-after": String(Math.ceil(((day + 1) * DAY_MS - at) / 1000)),
        }),
      );
    }
  };

  /** A provider the service answers fixed requests to. */
  interface Provider {
    /** Its name in the log. */
    readonly name: string;
    readonly access: ProviderAccess | undefined;
    readonly perMinute: SyncLimitName;
    /**
     * What a request to [url] counts toward in a UTC day: its `upstream_usage`
     * row and limit, and whether answers from the cache count too (else only
     * those the provider makes).
     */
    readonly perDay: (url: URL) => {
      readonly row: string;
      readonly limit: SyncLimitName;
      readonly cachedAnswersCount: boolean;
    };
    /** The provider request a phone's [url] stands for, with the Worker's [key]; null for none. */
    readonly request: (url: URL, key: string) => UpstreamRequest | null;
    /** How far apart its requests start, when it takes only so many a second. */
    readonly spacingMs?: number;
  }

  const wait =
    options.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  /**
   * Takes [provider]'s next turn: how long to wait before asking it, or null
   * when the turns already taken reach past `MAX_TURN_WAIT_MS`.
   */
  const takeTurn = (provider: Provider): number | null => {
    if (provider.spacingMs === undefined) return 0;
    const at = now();
    const start = Math.max(at, memory.upstreamTurns.get(provider.name) ?? -Infinity);
    if (start - at > MAX_TURN_WAIT_MS) return null;
    memory.upstreamTurns.set(provider.name, start + provider.spacingMs);
    return start - at;
  };

  /**
   * A route answering [provider]'s fixed requests: it needs a session and
   * counts the account's requests per minute and per day (`perDay` says
   * whether a cached answer counts toward the day); one the cache can't
   * answer waits its turn with a paced provider. Answers the provider's JSON, or `{ "error": "upstream_failed" }`
   * (502) when the provider fails, with nothing of the provider's error, and
   * `{ "error": "busy" }` (503) when too many requests wait their turn.
   */
  const proxied = (provider: Provider): Route =>
    withSession(async ({ url }, session) => {
      const { access } = provider;
      if (access === undefined) throw failure(503, "unavailable");
      if (!(await access.limiter.limit({ key: session.accountId })).success) {
        throw tooMany(provider.perMinute, now());
      }
      const request = provider.request(url, access.token);
      if (request === null) throw failure(400, "bad_request");
      const day = provider.perDay(url);
      if (day.cachedAnswersCount) await countUpstream(session.accountId, day.row, day.limit);
      const cached = await cachedAnswer(upstream, url.origin, request);
      if (cached !== null) return proxiedAnswer(cached);
      const turn = takeTurn(provider);
      if (turn === null) throw failure(503, "busy");
      if (!day.cachedAnswersCount) await countUpstream(session.accountId, day.row, day.limit);
      if (turn > 0) await wait(turn);
      const answer = await askUpstream(upstream, request);
      if (!answer.ok) {
        // The status alone: the request names a song or an artist.
        log(`sync service: ${provider.name} answered ${answer.status ?? "nothing"}`);
        throw failure(502, "upstream_failed");
      }
      await keepAnswer(upstream, url.origin, request, answer.body);
      return proxiedAnswer(answer.body);
    });

  /** Genius's search, song and referents, as the Lyrics view asks them (`@wave/core`'s `geniusProxy.ts`). */
  const genius = proxied({
    name: "genius",
    access: options.genius,
    perMinute: "maxGeniusRequestsPerMinute",
    perDay: () => ({ row: "genius", limit: "maxGeniusRequestsPerDay", cachedAnswersCount: false }),
    request: (url, token) => {
      const target = geniusUpstreamUrl(url.pathname, url.searchParams);
      return target === null
        ? null
        : {
            url: target,
            cacheKey: target,
            headers: { authorization: `Bearer ${token}`, accept: "application/json" },
            ttlSeconds: GENIUS_TTL_SECONDS,
            secrets: [token],
          };
    },
  });

  /**
   * Ticketmaster Discovery's attraction search and events, as a show check
   * asks them (`@wave/core`'s `ticketmasterProxy.ts`). Its key goes in the
   * URL, so the cache key is the URL without it.
   */
  const ticketmaster = proxied({
    name: "ticketmaster",
    access: options.ticketmaster,
    perMinute: "maxTicketmasterRequestsPerMinute",
    perDay: (url) =>
      url.pathname === "/v1/ticketmaster/attractions"
        ? {
            row: "ticketmaster:attractions",
            limit: "maxTicketmasterAttractionSearchesPerDay",
            cachedAnswersCount: true,
          }
        : {
            row: "ticketmaster:events",
            limit: "maxTicketmasterEventLookupsPerDay",
            cachedAnswersCount: true,
          },
    spacingMs: TICKETMASTER_SPACING_MS,
    request: (url, key) => {
      const target = ticketmasterUpstreamUrl(url.pathname, url.searchParams);
      return target === null
        ? null
        : {
            url: `${target}&apikey=${encodeURIComponent(key)}`,
            cacheKey: target,
            headers: { accept: "application/json" },
            ttlSeconds: TICKETMASTER_TTL_SECONDS,
            secrets: [key],
          };
    },
  });

  /**
   * The community gallery's page: held by the address's rate, like every request, and a page's
   * fixed size. A session is optional: with one, the page leaves out that account's own Looks
   * (they show in its Your Looks), and the answer is private to it. Both vary by Authorization,
   * so a shared cache never serves the public page to a request with a session.
   */
  const lookGallery: Route = async (context) => {
    const { url } = context;
    const sort = gallerySort(url.searchParams.get("sort"));
    const offset = galleryOffset(url.searchParams.get("cursor"));
    if (sort === null || offset === null) throw failure(400, "bad_request");
    const session = context.request.headers.has("authorization")
      ? await authenticate(context)
      : null;
    return json(await listGallery(db, sort, offset, session?.accountId ?? null), 200, {
      "cache-control": session === null ? "public, max-age=60" : "private, no-store",
      vary: "authorization",
    });
  };

  /**
   * Records one tap of Apply on a gallery Look (`{ "look": <gallery id> }`): by the session's
   * account when one is sent, else by the phone's own `applier` id. Answers 204 whether or not
   * it counted, so the count never shows; 404 when no published Look has that id.
   */
  const applyLook: Route = async (context) => {
    const session = context.request.headers.has("authorization")
      ? await authenticate(context)
      : null;
    const body = await readJson(context.request);
    const fields: Readonly<Record<string, unknown>> =
      typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
    const look = fields.look;
    if (typeof look !== "string" || !/^[0-9a-f]{32}$/.test(look)) throw failure(400, "bad_request");
    let applier: LookApplier;
    if (session !== null) applier = { kind: "account", id: session.accountId };
    else {
      const id = fields.applier;
      if (!isLookApplierId(id)) throw failure(400, "bad_request");
      applier = { kind: "phone", id };
    }
    if (!(await recordApply(db, look, applier, now()))) throw failure(404, "not_found");
    return new Response(null, { status: 204 });
  };

  /**
   * `PUT /v1/orbit`: the session's account's public orbit summary, replacing the one kept. A
   * body past `maxOrbitSummaryBytes` answers 413 unread; one Core's `parseOrbitSummary` refuses
   * answers 400 and keeps nothing.
   */
  const putOrbit = withSession(async ({ request }, session) => {
    const max = limits.maxOrbitSummaryBytes;
    if (Number(request.headers.get("content-length") ?? "0") > max) {
      throw overLimit("maxOrbitSummaryBytes");
    }
    const bytes = await readCapped(request, max);
    if (bytes === null) throw overLimit("maxOrbitSummaryBytes");
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw failure(400, "bad_request");
    }
    const summary = parseOrbitSummary(body);
    if (summary === null) throw invalid("not an orbit summary");
    await keepOrbit(db, session.accountId, summary, now());
    return new Response(null, { status: 204 });
  });

  /** `DELETE /v1/orbit`: the session's account's summary goes; 204 whether or not it had one. */
  const deleteOrbit = withSession(async (_context, session) => {
    await removeOrbit(db, session.accountId);
    return new Response(null, { status: 204 });
  });

  /** `GET /v1/orbits`: the other accounts' summaries built in the last 14 days. */
  const listOrbits = withSession(
    async (_context, session) =>
      new Response(await servedOrbits(db, session.accountId, now()), {
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      }),
  );

  /**
   * `POST /v1/listening`: the song that just started on one of the session's account's phones
   * (Listening now), stamped with the service's clock, replacing the one kept. One Core's
   * `parseListeningStart` refuses answers 400; while the account's profile is private, 403
   * `private`. Either way nothing is kept.
   */
  const postListening = withSession(async ({ request }, session) => {
    const start = parseListeningStart(await readJson(request));
    if (start === null) throw invalid("not a listening start");
    if (!(await keepListening(db, session.accountId, start, now()))) throw failure(403, "private");
    return new Response(null, { status: 204 });
  });

  /** `GET /v1/listening`: each other public account's latest shared song and the time. */
  const listListening = withSession(
    async (_context, session) =>
      new Response(await servedListening(db, session.accountId, now()), {
        headers: { "content-type": "application/json", "cache-control": "no-store" },
      }),
  );

  const shows = withSession(async ({ url }, session) => {
    const params = showsParams(url.searchParams);
    if (!params) throw failure(400, "bad_request");
    if (sources.length === 0 && params.countryCode !== "BR")
      return proxiedAnswer(JSON.stringify({ shows: [], failed: [] }));
    await countUpstream(session.accountId, "shows", "maxShowLookupsPerDay");
    return proxiedAnswer(
      JSON.stringify(
        await lookupShows(sources, {
          ...params,
          origin: url.origin,
          upstream,
          db,
          now,
          wait,
        }),
      ),
    );
  });

  const showsCalendar = withSession(async (_context, session) =>
    proxiedAnswer(JSON.stringify(await followedCalendar(db, session.accountId, limits.maxFollows))),
  );

  /** Each route by method and path. */
  const routes: Readonly<Record<string, Route>> = {
    "POST /v1/session": createSession,
    "DELETE /v1/session": endSession,
    "DELETE /v1/sessions": endAllSessions,
    "POST /v1/push": pushChanges,
    "GET /v1/pull": pullChanges,
    "GET /v1/timeline": readTimeline,
    "PUT /v1/timeline": writeTimeline,
    "GET /v1/update-pass": updatePass,
    "DELETE /v1/account": removeAccount,
    "PUT /v1/account/name": putAccountName,
    "GET /v1/accounts/search": findAccounts,
    "POST /v1/collaboration": makeCollaborative,
    "DELETE /v1/collaboration": endCollaborative,
    "GET /v1/collaboration/members": listMembers,
    "DELETE /v1/collaboration/members": removeOneMember,
    "DELETE /v1/collaboration/membership": leaveCollaborative,
    "POST /v1/collaboration/invites": sendOneInvite,
    "DELETE /v1/collaboration/invites": cancelOneInvite,
    "GET /v1/collaboration/invites": listSentInvites,
    "GET /v1/invites": listReceivedInvites,
    "POST /v1/invites/accept": acceptOneInvite,
    "POST /v1/invites/decline": declineOneInvite,
    "POST /v1/collaboration/push": pushPlaylist,
    "GET /v1/collaboration/pull": pullPlaylist,
    "GET /v1/genius/search": genius,
    "GET /v1/genius/song": genius,
    "GET /v1/genius/referents": genius,
    "GET /v1/ticketmaster/attractions": ticketmaster,
    "GET /v1/ticketmaster/events": ticketmaster,
    "GET /v1/shows": shows,
    "GET /v1/shows/calendar": showsCalendar,
    "GET /v1/looks": lookGallery,
    "POST /v1/looks/apply": applyLook,
    "POST /v1/logs": uploadLog,
    "PUT /v1/orbit": putOrbit,
    "DELETE /v1/orbit": deleteOrbit,
    "GET /v1/orbits": listOrbits,
    "POST /v1/listening": postListening,
    "GET /v1/listening": listListening,
  };

  return async (request) => {
    // Cloudflare sets it on every request that reaches the Worker; only the
    // tests leave it out. Kept only as a hash, and never logged.
    const address = request.headers.get("cf-connecting-ip");
    const addressKey = address === null ? null : await sha256Hex(address);
    try {
      if (
        addressKey !== null &&
        !(await options.addressLimiter.limit({ key: addressKey })).success
      ) {
        refused("address_limit");
        throw tooMany("maxRequestsPerAddressPerMinute", now());
      }
      const url = new URL(request.url);
      const route = routes[`${request.method} ${url.pathname}`];
      if (route === undefined) return json({ error: "not_found" }, 404);
      return await route({ request, url, addressKey });
    } catch (error) {
      if (error instanceof Answer) return error.response;
      // The message only: a request, and so a token, never reaches the log.
      logError(`sync service error: ${error instanceof Error ? error.message : "unknown"}`);
      return json({ error: "internal" }, 500);
    }
  };
};
