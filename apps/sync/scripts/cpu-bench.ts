/**
 * CPU per sync request (#1984), in-process: the service's wall time for a request minus the time
 * the stand-in for Turso spends answering it (`fakeTurso`, over a database file).
 *
 *   node scripts/cpu-bench.ts setup <dir>                 make the database and fill it with 12,001 rows
 *   node scripts/cpu-bench.ts run <dir> <db> <scenario>   time one scenario in a fresh process
 *
 * <db>: `turso` is the Worker's way to the database (src/turso.ts); `libsql` is the one before
 * it, a new `@libsql/client/web` and a new service per request, under today's routes (so it
 * shows the client's share, not all of what #1984 changed). `run` prints the first
 * request's time (`cold`: nothing of the service has run yet, as in a new isolate), the median
 * of the next nine and the median of the last forty (`warm`), in ms, with what went to Turso and
 * came back. `RUNS` sets how many requests it sends (120). The account takes 100,000 songs: set
 * up a new one when a push scenario answers 413.
 *
 * "calendar sparse" (200 follows, ten dates) and "calendar full" (5,000 follows, no dates)
 * replace this fixture account's follows. They run the Worker's startup warm-up before timing,
 * so cold is the first real request after startup, and report startup separately.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@libsql/client";
import { sha256Hex } from "@wave/core";
import { googleKeys } from "../src/google.ts";
import { SYNC_LIMITS } from "../src/limits.ts";
import { migrate } from "../src/migrations.ts";
import { type RateLimiter, createSyncService, serviceMemory } from "../src/service.ts";
import { fakeTurso } from "../src/testing.ts";
import { tursoDatabase } from "../src/turso.ts";
import { warmUp } from "../src/warmup.ts";

const [, , command, dir = "", dbKind = "libsql", scenario = ""] = process.argv;
const path = join(dir, "bench.db");
const fileUrl = `file:${path.replaceAll("\\", "/")}`;
const TOKEN = "A".repeat(43);
const ACCOUNT = "bench-account";

const limiter: RateLimiter = { limit: async () => ({ success: true }) };
const limits = { ...SYNC_LIMITS, maxRequestsPerMinute: 1e12 };
const keys = googleKeys((input, init) => fetch(input, init), Date.now);
const memory = serviceMemory();

const song = (id: string, at: number) => ({
  id,
  changedAt: at,
  phoneId: "phone-a",
  deleted: false,
  title: `Teardrop ${id}`,
  credit: "Massive Attack",
  album: "Mezzanine",
  albumArtist: "Massive Attack",
  discNumber: null,
  trackNumber: 3,
  durationMs: 330_000,
  releaseDate: "1998-04-20",
  year: 1998,
  genre: "Trip-Hop",
  videoId: null,
  addedAt: 1_700_000_000_000,
});
const play = (id: string) => ({
  id,
  songId: "recording:massive attack:teardrop:330",
  startedAt: 1_700_000_100_000,
  listenedMs: 200_000,
  durationMs: 330_000,
  endReason: "completed",
  counted: true,
  contextType: "album",
  contextId: "Mezzanine",
  contextPlaylistId: null,
  source: "phone",
  importedFrom: null,
});
const entry = (id: string, at: number) => ({
  id,
  changedAt: at,
  phoneId: "phone-a",
  deleted: false,
  playlistId: "playlist-1",
  orderKey: `a${id}`,
  songId: "recording:massive attack:teardrop:330",
  ytSong: null,
  removedAt: null,
  addedAt: 1_700_000_000_000,
  title: "Teardrop",
  credit: "Massive Attack",
  album: "Mezzanine",
  durationMs: 330_000,
  videoId: null,
});

const main = async (): Promise<void> => {
  if (command === "setup") {
    mkdirSync(dir, { recursive: true });
    const db = createClient({ url: fileUrl });
    await migrate(db);
    await db.execute({
      sql: "INSERT INTO accounts (id, google_sub, email, created_at) VALUES (?, 'sub', 'a@b.c', 1)",
      args: [ACCOUNT],
    });
    await db.execute({
      sql: "INSERT INTO sessions (token_hash, account_id, created_at, last_used_at) VALUES (?, ?, ?, ?)",
      args: [await sha256Hex(TOKEN), ACCOUNT, Date.now(), Date.now()],
    });
    db.close();
  }

  // The stand-in for Turso, timed: what it spends isn't the service's.
  const file = createClient({ url: fileUrl });
  const stand = fakeTurso(file);
  let spent = 0;
  let calls = 0;
  let toTurso = 0;
  let fromTurso = 0;
  const tursoFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const started = performance.now();
    try {
      calls++;
      toTurso +=
        input instanceof Request
          ? (await input.clone().text()).length
          : typeof init?.body === "string"
            ? init.body.length
            : 0;
      const response = await stand.fetch(input, init);
      const text = await response.text();
      fromTurso += text.length;
      return new Response(text, { status: response.status, headers: response.headers });
    } finally {
      spent += performance.now() - started;
    }
  }) as typeof fetch;
  const take = () => {
    const taken = { spent, calls, toTurso, fromTurso };
    spent = calls = toTurso = fromTurso = 0;
    return taken;
  };
  const url = "http://turso.test";
  const options = {
    addressLimiter: limiter,
    failedLookupLimiter: limiter,
    googleClientId: "client",
    googleKeys: keys,
    memory,
    limits,
  };
  let handle: (request: Request) => Promise<Response>;
  if (dbKind === "libsql") {
    const web = await import("@libsql/client/web");
    handle = (request) =>
      createSyncService({
        ...options,
        db: web.createClient({ url, authToken: "token", fetch: tursoFetch }),
      })(request);
  } else {
    let service: ((request: Request) => Promise<Response>) | undefined;
    handle = (request) => {
      service ??= createSyncService({
        ...options,
        db: tursoDatabase({ url, authToken: "token", fetch: tursoFetch }),
      });
      return service(request);
    };
  }

  const request = (method: string, route: string, json?: unknown): Request =>
    new Request(`https://sync.wave.test${route}`, {
      method,
      headers: {
        authorization: `Bearer ${TOKEN}`,
        "cf-connecting-ip": "203.0.113.7",
        ...(json === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(json === undefined ? {} : { body: JSON.stringify(json) }),
    });

  /** Runs one request; gives the service's own time in ms and what it sent Turso. */
  const timed = async (make: () => Request) => {
    const built = make();
    take();
    const started = performance.now();
    const response = await handle(built);
    const body = await response.text();
    const wall = performance.now() - started;
    const seen = take();
    if (response.status >= 300) throw new Error(`${response.status}: ${body}`);
    return { ms: wall - seen.spent, answer: body.length, ...seen };
  };

  if (command === "setup") {
    let n = 0;
    const many = <T>(count: number, make: (id: string, at: number) => T): T[] =>
      Array.from({ length: count }, () => make(`row-${++n}`, 1_700_000_000_000 + n));
    for (let i = 0; i < 20; i++)
      await timed(() => request("POST", "/v1/push", { songs: many(200, song) }));
    await timed(() =>
      request("POST", "/v1/push", {
        playlists: [
          {
            id: "playlist-1",
            changedAt: 1,
            phoneId: "phone-a",
            deleted: false,
            name: "One",
            createdAt: 1,
          },
        ],
      }),
    );
    for (let i = 0; i < 20; i++)
      await timed(() => request("POST", "/v1/push", { playlistEntries: many(200, entry) }));
    for (let i = 0; i < 20; i++)
      await timed(() => request("POST", "/v1/push", { plays: many(200, (id) => play(id)) }));
    writeFileSync(join(dir, "rows.txt"), String(n));
    console.log(`set up ${n} rows`);
    return;
  }

  const rows = Number(readFileSync(join(dir, "rows.txt"), "utf8"));
  let n = Date.now();
  const fresh = <T>(count: number, make: (id: string, at: number) => T): T[] =>
    Array.from({ length: count }, () => make(`new-${process.pid}-${++n}`, Date.now()));
  const calendar = scenario === "calendar sparse" || scenario === "calendar full";
  if (calendar) {
    const count = scenario === "calendar full" ? limits.maxFollows : 200;
    await file.execute({ sql: "DELETE FROM follows WHERE account_id=?", args: [ACCOUNT] });
    await file.execute("DELETE FROM weekly_shows WHERE artist_key GLOB 'artist[0-9]*'");
    await file.execute({
      sql: `WITH RECURSIVE artists(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM artists WHERE i<?)
            INSERT INTO follows (account_id,id,change_no,changed_at,phone_id,deleted,name,level)
            SELECT ?, 'artist'||i,i,1,'phone',0,'artist'||i,'shows' FROM artists`,
      args: [count, ACCOUNT],
    });
    if (scenario === "calendar sparse") {
      for (let i = 1; i <= 10; i++) {
        const key = `artist${i}`;
        const shows = [
          {
            id: `weekly:${i}`,
            artistKey: key,
            country: "BR",
            startsAt: "2027-01-22T21:00:00-03:00",
            city: "Rio",
            venue: "Arena",
            ticketUrl: "https://example.com/tickets",
          },
        ];
        await file.execute({
          sql: "INSERT INTO weekly_shows (artist_key, week, state, shows, suppressed) VALUES (?, '2026-12-28', '{}', ?, '[]')",
          args: [key, JSON.stringify(shows)],
        });
      }
    }
  }
  const readCalendar = () => request("GET", "/v1/shows/calendar");
  const scenarios: Record<string, () => Request> = {
    "calendar sparse": readCalendar,
    "calendar full": readCalendar,
    "session+1 query": () => request("GET", "/v1/invites"),
    "empty pull": () => request("GET", `/v1/pull?since=${rows + 10_000_000}`),
    "pull 200 songs": () => request("GET", "/v1/pull?since=0"),
    "pull 200 entries": () => request("GET", "/v1/pull?since=4500"),
    "pull 200 plays": () => request("GET", "/v1/pull?since=9000"),
    "push 1 play": () => request("POST", "/v1/push", { plays: fresh(1, (id) => play(id)) }),
    "push 100 songs": () => request("POST", "/v1/push", { songs: fresh(100, song) }),
    "push 100 plays": () => request("POST", "/v1/push", { plays: fresh(100, (id) => play(id)) }),
    "push 1000 plays": () => request("POST", "/v1/push", { plays: fresh(1000, (id) => play(id)) }),
  };
  // Node loads its own fetch, streams and crypto on first use, which workerd has built in: use
  // them once, and the stand-in, before the first request, so "cold" is the service's own code.
  for (let i = 0; i < 3; i++) {
    const warm = new Request("https://warm.test/x?y=1", {
      method: "POST",
      headers: { authorization: "Bearer x", "content-type": "application/json" },
      body: JSON.stringify({ a: [1, 2, 3] }),
    });
    JSON.parse(new TextDecoder().decode(new Uint8Array(await warm.arrayBuffer())));
    new URL(warm.url).searchParams.get("y");
    await Response.json({ ok: true }, { status: 200, headers: { a: "b" } }).text();
    await new Response(null, { status: 204 }).text();
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode("warm"));
    const answer = await tursoFetch("http://turso.test/v2/pipeline", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer t" },
      body: JSON.stringify({
        baton: null,
        requests: [
          { type: "execute", stmt: { sql: "SELECT 1 AS one", args: [] } },
          { type: "close" },
        ],
      }),
    });
    await answer.json();
  }
  if (calendar) {
    const start = performance.now();
    await warmUp();
    console.log("isolate warm-up ms", (performance.now() - start).toFixed(2));
  }
  const make = scenarios[scenario];
  if (make === undefined) throw new Error(`scenarios: ${Object.keys(scenarios).join(", ")}`);
  const runs = Number(process.env["RUNS"] ?? 120);
  const times: number[] = [];
  let first: Awaited<ReturnType<typeof timed>> | undefined;
  for (let i = 0; i < runs; i++) {
    const result = await timed(make);
    first ??= result;
    times.push(result.ms);
  }
  const median = (values: number[]): number =>
    values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] ?? NaN;
  console.log(
    JSON.stringify({
      db: dbKind,
      scenario,
      cold: +(times[0] ?? NaN).toFixed(2),
      next9: +median(times.slice(1, 10)).toFixed(2),
      warm: +median(times.slice(-40)).toFixed(2),
      calls: first?.calls,
      toTurso: first?.toTurso,
      fromTurso: first?.fromTurso,
      answer: first?.answer,
    }),
  );
};

await main();
