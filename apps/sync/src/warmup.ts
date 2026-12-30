/**
 * Runs the routes phones call most once, at an isolate's start, against a database that is
 * only this file's answers, so their code is compiled before the first request (#2070).
 *
 * V8 compiles a function the first time it runs. In a new isolate the first pull or push pays
 * for compiling everything it runs, 4–10 ms on Cloudflare, and at Wave's traffic isolates are
 * often new: that was most of the request CPU's P99. An isolate's start has its own limit, apart
 * from a request's CPU, so the compiling moves there. Nothing here leaves the isolate: no
 * `fetch`, no binding, no timer, no random value, which the runtime refuses at startup anyway.
 * Its request and answer bodies are plain objects, so nothing waits on the event loop, and it
 * finishes before the module does.
 */

import { SYNC_PUSH_BATCH } from "@wave/core";
import { SYNC_TABLES } from "./tables.ts";
import { type SyncService, createSyncService, serviceMemory } from "./service.ts";
import { tursoDatabase } from "./turso.ts";
import type { Upstream } from "./proxy.ts";

type Cell =
  | { readonly type: "integer"; readonly value: string }
  | { readonly type: "text"; readonly value: string };

/** A result of one statement, with [rows] by column name. */
const result = (names: readonly string[], rows: readonly (readonly Cell[])[]) => ({
  cols: names.map((name) => ({ name })),
  rows,
  affected_row_count: 0,
  last_insert_rowid: null,
});

const integer = (value: number): Cell => ({ type: "integer", value: String(value) });
const text = (value: string): Cell => ({ type: "text", value });

/** The id of the row the warm-up's database holds in every table; its pushes add another. */
const HELD = "warm-up-held";

/**
 * What the warm-up's database answers [sql]: a live session, a row held in each table (older
 * than any pushed, so a push changes it), a pull page with a row of each table, else no row.
 */
const answer = (sql: string) => {
  if (sql.startsWith("UPDATE sessions")) {
    // A session used now, within its minute's limit.
    return result(
      ["account_id", "window_count", "last_used_at"],
      [[text("warm-up"), integer(1), integer(Number.MAX_SAFE_INTEGER)]],
    );
  }
  if (sql.startsWith("SELECT change_seq")) return result(["change_seq"], [[integer(0)]]);
  if (sql.startsWith("INSERT INTO log_usage")) return result(["bytes"], [[integer(1)]]);
  if (sql.startsWith("WITH followed")) {
    const show = {
      id: "weekly:1",
      artistKey: "warm-up",
      country: "BR",
      startsAt: "2027-01-22T21:00:00-03:00",
      city: "Rio",
      venue: "Arena",
      ticketUrl: "https://example.com/tickets",
    };
    return result(
      ["artist_key", "artists", "shows", "suppressed"],
      [
        [text(""), text('["warm-up"]'), text(""), text("")],
        [text("warm-up"), text(""), text(JSON.stringify([show])), text("[]")],
      ],
    );
  }
  if (sql.startsWith("WITH page")) {
    return result(
      ["t", "change_no", "wire"],
      SYNC_TABLES.map((_, t) => [integer(t), integer(t + 1), text(`{"id":"${HELD}"}`)]),
    );
  }
  if (sql.startsWith("SELECT id") && sql.includes(" IN (")) {
    return result(
      ["id", "changed_at", "phone_id", "deleted", "restored_at"],
      [[text(HELD), integer(0), text("warm-up"), integer(0), integer(0)]],
    );
  }
  // A public profile's start, kept.
  if (sql.startsWith("INSERT INTO listening")) return { ...result([], []), affected_row_count: 1 };
  return result([], []);
};

interface HranaStep {
  readonly stmt: { readonly sql?: string; readonly sql_id?: number };
}

interface HranaRequest {
  readonly type: string;
  readonly sql?: string;
  readonly sql_id?: number;
  readonly stmt?: HranaStep["stmt"];
  readonly batch?: { readonly steps: readonly HranaStep[] };
}

/**
 * Turso's pipeline as the warm-up sees it: `tursoDatabase` reads `ok`, `status` and `json()`
 * of an answer, which here is a plain object, not a `Response`.
 */
const cannedTurso = ((_url: string, init: { readonly body: string }) => {
  const stored = new Map<number, string>();
  const sqlOf = (stmt: HranaStep["stmt"]): string =>
    stmt.sql ?? (stmt.sql_id === undefined ? "" : (stored.get(stmt.sql_id) ?? ""));
  const { requests } = JSON.parse(init.body) as { readonly requests: readonly HranaRequest[] };
  const results = requests.map((request) => {
    if (request.type === "store_sql") {
      stored.set(request.sql_id ?? -1, request.sql ?? "");
      return { type: "ok", response: { type: "store_sql" } };
    }
    if (request.type === "execute" && request.stmt !== undefined) {
      return { type: "ok", response: { type: "execute", result: answer(sqlOf(request.stmt)) } };
    }
    if (request.type === "batch" && request.batch !== undefined) {
      const steps = request.batch.steps;
      return {
        type: "ok",
        response: {
          type: "batch",
          result: {
            step_results: steps.map((step) => answer(sqlOf(step.stmt))),
            step_errors: steps.map(() => null),
          },
        },
      };
    }
    return { type: "ok", response: { type: request.type } };
  });
  const body = { baton: null, base_url: null, results };
  return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
}) as unknown as typeof fetch;

/**
 * A request to the warm-up's service: the members it reads, with [body] (JSON, or bytes of
 * [type]) as its body, which reads at once.
 */
const request = (
  method: string,
  path: string,
  body?: unknown,
  type = "application/json",
): Request => {
  const bytes =
    body === undefined
      ? null
      : body instanceof Uint8Array
        ? body
        : new TextEncoder().encode(JSON.stringify(body));
  let read = false;
  return {
    method,
    url: `https://warm-up.invalid${path}`,
    headers: new Headers({
      authorization: `Bearer ${"A".repeat(43)}`,
      ...(bytes === null
        ? {}
        : { "content-type": type, "content-length": String(bytes.byteLength) }),
    }),
    body:
      bytes === null
        ? null
        : {
            getReader: () => ({
              read: () => {
                const done = read;
                read = true;
                return Promise.resolve(done ? { done, value: undefined } : { done, value: bytes });
              },
              cancel: () => Promise.resolve(),
            }),
          },
    arrayBuffer: () => Promise.resolve((bytes ?? new Uint8Array(0)).buffer),
  } as unknown as Request;
};

/** A value [kind] takes, as Core's `syncFieldFits` reads it. */
const sample = (kind: unknown): unknown => {
  if (Array.isArray(kind)) return kind.find((value) => value !== null) ?? null;
  if (kind === "text") return "warm-up";
  if (kind === "int") return 1;
  if (kind === "bool") return false;
  return null;
};

/** One row of each table, as a phone pushes it. */
const pushes = (): unknown[] =>
  SYNC_TABLES.map((table) => {
    const fields = {
      ...Object.fromEntries(
        Object.entries(table.fields).map(([name, kind]) => [name, sample(kind)]),
      ),
      // An entry holds a song by its recording key or as a YouTube song (`tables.ts`).
      ...(table.name === "playlistEntries" ? { songId: "warm-up" } : {}),
    };
    const row = (id: string) =>
      table.kind === "plays"
        ? { id, ...fields }
        : { id, changedAt: 1, phoneId: "warm-up", deleted: false, ...fields };
    // A full batch (Core's `SYNC_PUSH_BATCH`): one row the database holds and the rest new, so the
    // merge's two ways run, and run as often as in a phone's push.
    return {
      [table.name]: [
        row(HELD),
        ...Array.from({ length: SYNC_PUSH_BATCH.maxRows - 1 }, (_, n) => row(`warm-up-${n}`)),
      ],
    };
  });

/** A public orbit as a phone puts it (Core's `parseOrbitSummary`). */
const orbit = () => ({
  at: 0,
  orbit: Array.from({ length: 9 }, (_, n) => ({
    recordingKey: `warm-up ${n}`,
    videoId: null,
    title: "warm-up",
    credit: "warm-up",
    album: null,
    albumArtist: "warm-up",
    durationMs: 1,
  })),
  taste: { songs: [["warm-up 0", 1]], artists: [["warm-up", 1]], genres: [["warm-up", 1]] },
  disliked: [],
});

/** A provider's answer: JSON, as askUpstream reads it (`status`, `headers` and `text()`). */
const PROVIDER_ANSWER = '{"_embedded":{"attractions":[]},"page":{"totalElements":0}}';

/**
 * Ticketmaster and Genius as the warm-up sees them: every other ask finds the answer in the
 * cache, and the rest go to a provider that answers at once, so both of a provider route's ways
 * run. The runtime refuses a `Response` with a body at start-up, so these are plain objects.
 */
const cannedUpstream = (): Upstream => {
  let asked = 0;
  const answer = { text: () => Promise.resolve(PROVIDER_ANSWER) };
  return {
    fetch: () =>
      Promise.resolve({
        status: 200,
        headers: new Headers({ "content-type": "application/json;charset=utf-8" }),
        text: answer.text,
      } as unknown as Response),
    cache: {
      match: () =>
        Promise.resolve((asked++ % 2 === 1 ? answer : undefined) as Response | undefined),
      put: () => Promise.resolve(),
    },
  };
};

/** The requests a phone sends, in its sync's order, then Home's show check and the Lyrics view's. */
const requests = (): Request[] => [
  request("GET", "/v1/pull?since=0"),
  request("GET", "/v1/collaboration/pull?playlist=warm-up"),
  request("GET", "/v1/invites"),
  request("GET", "/v1/shows/calendar"),
  request("GET", "/v1/orbits"),
  request("PUT", "/v1/orbit", orbit()),
  request("POST", "/v1/listening", {
    recordingKey: "warm-up",
    videoId: null,
    title: "warm-up",
    credit: "warm-up",
    album: null,
    durationMs: 1,
  }),
  request("GET", "/v1/listening"),
  // A gzip of nothing: the app log's upload, to a bucket that keeps nothing.
  request(
    "POST",
    "/v1/logs",
    new Uint8Array([31, 139, 8, 0, 0, 0, 0, 0, 0, 3, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    "application/gzip",
  ),
  ...pushes().map((body) => request("POST", "/v1/push", body)),
  request("GET", "/v1/ticketmaster/attractions?keyword=warm-up"),
  request("GET", "/v1/ticketmaster/events?attractionId=warm-up&countryCode=BR"),
  request("GET", "/v1/genius/search?q=warm-up"),
];

/**
 * Runs [requests] through a service on the canned database, and gives each one's status (the
 * Worker drops them).
 */
export const warmUp = async (): Promise<number[]> => {
  const allow = { limit: () => Promise.resolve({ success: true }) };
  const service: SyncService = createSyncService({
    db: tursoDatabase({ url: "https://warm-up.invalid", fetch: cannedTurso }),
    addressLimiter: allow,
    failedLookupLimiter: allow,
    googleClientId: "warm-up",
    memory: serviceMemory(),
    log: () => undefined,
    // Each route's answer is refused at start-up (see the top), which is no failure to report.
    logError: () => undefined,
    logBucket: {
      put: () => Promise.resolve(null),
      list: () => Promise.resolve({ objects: [], truncated: false }),
      delete: () => Promise.resolve(),
    },
    upstream: cannedUpstream(),
    ticketmaster: { token: "warm-up", limiter: allow },
    genius: { token: "warm-up", limiter: allow },
    // A provider's turn comes at once: the runtime refuses timers at start-up.
    wait: () => Promise.resolve(),
  });
  const statuses: number[] = [];
  // Three times over: V8 compiles a function again, faster, after its first few runs.
  for (const each of [...requests(), ...requests(), ...requests()]) {
    try {
      statuses.push((await service(each)).status);
    } catch {
      // A route that needs more than this database answers still compiled what it ran.
      statuses.push(0);
    }
  }
  return statuses;
};
