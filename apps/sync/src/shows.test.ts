import assert from "node:assert/strict";
import { test } from "node:test";
import { SYNC_LIMITS } from "./limits.ts";
import { followedCalendar } from "./shows.ts";
import { fakeTurso, freshDatabase, harness } from "./testing.ts";
import { tursoDatabase } from "./turso.ts";

const path = "/v1/shows?artist=Ana&countryCode=BR";
const calendar = "/v1/shows/calendar";

const concert = {
  id: "weekly:festival",
  festivalName: "Festival do Rio",
  artistKey: "ana",
  country: "BR",
  startsAt: "2027-01-22T21:00:00-03:00",
  venueStart: "2027-01-22T21:00:00",
  city: "Rio",
  venue: "Arena",
  ticketUrl: "https://example.com/ana",
  soldOut: true,
};

test("a full calendar without dates reads the artist list without a result row per follow", async () => {
  const file = await freshDatabase();
  const { maxFollows } = SYNC_LIMITS;
  await file.execute({
    sql: `WITH RECURSIVE artists(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM artists WHERE i<?)
          INSERT INTO follows (account_id,id,change_no,changed_at,phone_id,deleted,name,level)
          SELECT 'one','artist'||i,i,1,'phone',0,'artist'||i,'shows' FROM artists`,
    args: [maxFollows],
  });
  const turso = fakeTurso(file);
  const db = tursoDatabase({ url: "libsql://test.invalid", fetch: turso.fetch });
  let read = 0;
  const result = await followedCalendar(
    {
      ...db,
      execute: async (statement) => {
        const answer = await db.execute(statement);
        read += answer.rows.length;
        return answer;
      },
    },
    "one",
    maxFollows,
  );
  assert.deepEqual(result, {
    artistKeys: Array.from({ length: maxFollows }, (_, i) => `artist${i + 1}`).sort(),
    shows: [],
    suppressed: [],
  });
  assert.equal(turso.calls.length, 1);
  assert.equal(read, 1);
  await assert.rejects(followedCalendar(db, "one", maxFollows - 1), /exceeds follow limit/);
});

test("Home gets only this account's active shows in one private calendar without provider calls", async () => {
  const service = await harness({ shows: bands, limits: { maxShowLookupsPerDay: 0 } });
  assert.equal((await service.request("GET", calendar)).status, 401);
  const session = await service.signIn();
  const old = { ...concert, startsAt: "2027-01-15T23:59:59", venueStart: "2027-01-15" };
  for (const key of ["zed", "ana", "bo", "cat", "dani", "empty", "cancelled"]) {
    await service.db.execute({
      sql: `INSERT INTO follows (account_id,id,change_no,changed_at,phone_id,deleted,name,level)
            SELECT id,?,1,1,'phone',?,?,? FROM accounts`,
      args: [key, Number(key === "cat"), key.toUpperCase(), key === "bo" ? "releases" : "shows"],
    });
    if (key === "dani") continue; // Synced follow without a published calendar row.
    await service.db.execute({
      sql: "INSERT INTO weekly_shows (artist_key, week, state, shows, suppressed) VALUES (?, '2026-10-12', '{}', ?, ?)",
      args: [
        key,
        JSON.stringify(
          key === "empty" || key === "cancelled"
            ? []
            : [{ ...concert, artistKey: key, notes: "private" }],
        ),
        JSON.stringify(key === "empty" ? [] : [{ ...old, artistKey: key }]),
      ],
    });
  }
  const other = await service.signIn({ sub: "google-sub-2", email: "bo@example.com" });
  const answer = await service.request("GET", calendar, { session });
  assert.equal(answer.status, 200);
  assert.equal(answer.headers.get("cache-control"), "no-store");
  assert.deepEqual(await answer.json(), {
    artistKeys: ["ana", "cancelled", "dani", "empty", "zed"],
    shows: [concert, { ...concert, artistKey: "zed" }],
    suppressed: [old, { ...old, artistKey: "cancelled" }, { ...old, artistKey: "zed" }],
  });
  assert.deepEqual(await (await service.request("GET", calendar, { session: other })).json(), {
    artistKeys: [],
    shows: [],
    suppressed: [],
  });
  assert.deepEqual(service.upstream.calls, []);
});

test("Home gets no partial calendar when a followed artist's stored projection is invalid", async () => {
  const service = await harness();
  const session = await service.signIn();
  for (const key of ["ana", "bo"]) {
    await service.db.execute({
      sql: `INSERT INTO follows (account_id,id,change_no,changed_at,phone_id,deleted,name,level)
            SELECT id,?,1,1,'phone',0,?,'shows' FROM accounts`,
      args: [key, key],
    });
    await service.db.execute({
      sql: "INSERT INTO weekly_shows (artist_key, week, state, shows, suppressed) VALUES (?, '2026-10-12', '{}', ?, '[]')",
      args: [key, JSON.stringify([concert])],
    });
  }
  // The second row wrongly carries Ana's show.
  const answer = await service.request("GET", calendar, { session });
  assert.equal(answer.status, 500);
  assert.deepEqual(await answer.json(), { error: "internal" });
});

test("Brazil gets the shared calendar without provider credentials, even after an account leaves", async () => {
  const service = await harness();
  const old = { ...concert, startsAt: "2027-01-15T23:59:59", venueStart: "2027-01-15" };
  await service.db.execute({
    sql: "INSERT INTO weekly_shows (artist_key, week, state, shows, suppressed) VALUES ('ana', '2026-10-12', ?, ?, ?)",
    args: [
      '{"evidence":"private"}',
      JSON.stringify([{ ...concert, notes: "private" }]),
      JSON.stringify([{ ...old, notes: "private" }]),
    ],
  });
  const session = await service.signIn();
  const get = async (token: string, url = path) =>
    (await service.request("GET", url, { session: token })).json();
  const expected = { shows: [concert], suppressed: [old], failed: [] };
  assert.deepEqual(await get(session, path.replace("Ana", "ANA")), expected);
  assert.deepEqual(await get(session, path.replace("BR", "US")), { shows: [], failed: [] });
  assert.deepEqual(await get(session, path.replace("Ana", "Other")), {
    shows: [],
    suppressed: [],
    failed: [],
  });
  const removed = await service.request("DELETE", "/v1/account", {
    session,
    json: { idToken: await service.google.idToken() },
  });
  assert.equal(removed.status, 204);
  const other = await service.signIn({ sub: "google-sub-2", email: "bo@example.com" });
  assert.deepEqual(await get(other), expected);
  assert.deepEqual(service.upstream.calls, []);
});

test("extra shows need a session and a fixed query even with all sources disabled", async () => {
  const service = await harness();
  assert.equal((await service.request("GET", path)).status, 401);
  const session = await service.signIn();
  for (const invalid of [path + "&url=x", path + "&artist=x", "/v1/shows?artist=Ana"]) {
    assert.equal((await service.request("GET", invalid, { session })).status, 400);
  }
  const response = await service.request("GET", path, { session });
  assert.deepEqual(await response.json(), { shows: [], suppressed: [], failed: [] });
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(service.upstream.calls, []);
});

const limits = { perDay: 2, spacingMs: 1000, ttlSeconds: 3600 };
const bands = {
  BANDSINTOWN_APP_ID: "worker-only",
  SHOW_LIMITS: JSON.stringify({ bandsintown: limits }),
};
const event = {
  id: "456",
  lineup: ["Ana"],
  datetime: "2028-01-20T20:00:00",
  venue: { city: "Rio", name: "Arena", country: "Brazil" },
  url: "https://www.bandsintown.com/e/456",
};

test("bad calendar data fails only that source, without disclosing invalid links", async () => {
  const service = await harness({ shows: bands });
  service.upstream.answer = () => Response.json([event]);
  const session = await service.signIn();
  for (const invalid of [
    { artistKey: "other" },
    { country: "PT" },
    { ticketUrl: "https://user:password@example.com/" },
    { ticketUrl: "https://example.com/show?access_token=private" },
    { ticketUrl: "https://localhost/show" },
    { ticketUrl: "https://127.0.0.1/show" },
    { ticketUrl: "https://[::1]/show" },
    { id: "weekly:" },
    { festivalName: 7 },
    { festivalName: " " },
  ]) {
    await service.db.execute({
      sql: "INSERT OR REPLACE INTO weekly_shows (artist_key, week, state, shows, suppressed) VALUES ('ana', '2026-10-12', '{}', ?, '[]')",
      args: [JSON.stringify([{ ...concert, ...invalid }])],
    });
    const result = await (await service.request("GET", path, { session })).json();
    assert.deepEqual(result.failed, []);
    assert.equal(result.weeklyFailed, true);
    assert.deepEqual(
      result.shows.map((s: { ticketUrl: string }) => s.ticketUrl),
      [event.url],
    );
  }
});

test("two accounts share successful lookups and a daily budget across artists", async () => {
  const service = await harness({ shows: bands });
  service.upstream.answer = () => Response.json([event]);
  const session = await service.signIn();
  const bo = await service.signIn({ sub: "google-sub-2", email: "bo@example.com" });
  const get = async (artist: string, token: string) =>
    (await service.request("GET", path.replace("Ana", artist), { session: token })).json();
  for (const token of [session, bo]) {
    const reply = await get("Ana", token);
    assert.equal(reply.shows[0].ticketUrl, event.url);
    assert.deepEqual(reply.failed, []);
  }
  assert.equal(service.upstream.calls.length, 1);
  assert.equal(
    service.upstream.calls[0]?.url,
    "https://rest.bandsintown.com/artists/Ana/events?date=upcoming&app_id=worker-only",
  );
  await get("Another", bo);
  assert.deepEqual(await get("Third", session), {
    shows: [],
    suppressed: [],
    failed: ["bandsintown"],
  });
  assert.equal(service.upstream.calls.length, 2);
  assert.ok(service.upstream.calls[1]!.at - service.upstream.calls[0]!.at >= 1000);
  service.now += 86400000;
  await get("Ana", bo);
  assert.equal(service.upstream.calls.length, 3);
});

const artistPage = "https://www.eventim.com.br/artist/ana/";
const all = {
  ...bands,
  SONGKICK_API_KEY: "secret-key",
  EVENTIM_BR_ARTISTS: JSON.stringify({
    Ana: artistPage,
    Other: "https://www.eventim.com.br.example/artist/other/",
  }),
  SHOW_LIMITS: JSON.stringify({ bandsintown: limits, songkick: limits, eventim: limits }),
};

test("a Bandsintown outage leaves Songkick and authorized Eventim Brazil tickets available", async () => {
  const service = await harness({ shows: all });
  const session = await service.signIn();
  service.upstream.answer = (url) => {
    if (url === artistPage)
      return new Response(
        '<script type="application/ld+json">' +
          JSON.stringify({
            "@type": "MusicEvent",
            startDate: "2028-02-20",
            location: { name: "Arena", address: { addressLocality: "Rio", addressCountry: "BR" } },
            url: "https://www.eventim.com.br/event/456",
          }) +
          "</script>",
        { headers: { "content-type": "text/html" } },
      );
    if (url === "https://api.songkick.com/api/3.0/search/artists.json?query=Ana&apikey=secret-key")
      return Response.json({
        resultsPage: { status: "ok", results: { artist: [{ id: 54, displayName: "Ana" }] } },
      });
    if (url === "https://api.songkick.com/api/3.0/artists/54/calendar.json?apikey=secret-key")
      return Response.json({
        resultsPage: {
          status: "ok",
          results: {
            event: [
              {
                id: 88,
                start: { date: "2028-02-19" },
                venue: {
                  displayName: "Arena",
                  metroArea: { displayName: "Rio", country: { displayName: "Brazil" } },
                },
                uri: "https://www.songkick.com/concerts/88",
              },
            ],
          },
        },
      });
    return new Response("worker-only", { status: 429, headers: { "retry-after": "600" } });
  };
  const ask = async () => (await service.request("GET", path, { session })).json();
  const result = await ask();
  assert.deepEqual(result.failed, ["bandsintown"]);
  assert.deepEqual(
    result.shows.map((s: { ticketUrl: string }) => s.ticketUrl),
    ["https://www.songkick.com/concerts/88", "https://www.eventim.com.br/event/456"],
  );
  assert.equal(service.upstream.calls.length, 4);
  assert.equal(service.upstream.cached(), 3);
  assert.deepEqual(await ask(), result);
  assert.equal(service.upstream.calls.length, 4);
  service.now += 600000;
  await ask();
  assert.equal(service.upstream.calls.length, 5);
});

test("the phone cannot choose a different host, follow a redirect or request Eventim outside Brazil", async () => {
  const service = await harness({
    shows: { SHOW_LIMITS: all.SHOW_LIMITS, EVENTIM_BR_ARTISTS: all.EVENTIM_BR_ARTISTS },
  });
  const session = await service.signIn();
  service.upstream.answer = () => Response.redirect("https://other.test");
  for (const query of [
    path.replace("Ana", "Other"),
    path.replace("BR", "US"),
    path.replace("Ana", "Unlisted"),
  ]) {
    assert.deepEqual(await (await service.request("GET", query, { session })).json(), {
      shows: [],
      ...(query.endsWith("BR") && { suppressed: [] }),
      failed: [],
    });
  }
  assert.deepEqual(await (await service.request("GET", path, { session })).json(), {
    shows: [],
    suppressed: [],
    failed: ["eventim"],
  });
  assert.deepEqual(
    service.upstream.calls.map((c) => c.url),
    [artistPage],
  );
});

test("limits must be explicit and malformed or disabled grants cost no calls", async () => {
  for (const shows of [
    { BANDSINTOWN_APP_ID: bands.BANDSINTOWN_APP_ID },
    { SHOW_LIMITS: all.SHOW_LIMITS },
    { ...bands, SHOW_LIMITS: "invalid" },
    { ...bands, SHOW_LIMITS: JSON.stringify({ bandsintown: { ...limits, perDay: 0 } }) },
  ]) {
    const service = await harness({ shows });
    const session = await service.signIn();
    assert.deepEqual(await (await service.request("GET", path, { session })).json(), {
      shows: [],
      suppressed: [],
      failed: [],
    });
    assert.deepEqual(service.upstream.calls, []);
  }
});

test("different Worker instances cannot spend the same last call", async () => {
  const shows = {
    ...bands,
    SHOW_LIMITS: JSON.stringify({ bandsintown: { ...limits, perDay: 1 } }),
  };
  const a = await harness({ shows });
  const b = await harness({ shows }, a.db);
  a.upstream.answer = b.upstream.answer = () => Response.json([]);
  const session = await a.signIn();
  const bo = await b.signIn({ sub: "google-sub-2", email: "bo@example.com" });
  const replies = await Promise.all([
    a.request("GET", path, { session }),
    b.request("GET", path, { session: bo }),
  ]);
  assert.equal(a.upstream.calls.length + b.upstream.calls.length, 1);
  const results = await Promise.all(replies.map((r) => r.json()));
  assert.deepEqual(
    results.flatMap((r) => r.failed),
    ["bandsintown"],
  );
});

test("a cached lookup counts against the account's allowance independently of Ticketmaster", async () => {
  const service = await harness({ shows: bands, limits: { maxShowLookupsPerDay: 2 } });
  service.upstream.answer = () => Response.json([]);
  const session = await service.signIn();
  const ask = () => service.request("GET", path, { session });
  assert.equal((await ask()).status, 200);
  assert.equal((await ask()).status, 200);
  const limited = await ask();
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "43200");
  assert.equal(service.upstream.calls.length, 1);
  assert.equal(
    (await service.request("GET", "/v1/ticketmaster/attractions?keyword=Ana", { session })).status,
    200,
  );
});

test("no cache or reply holds a reflected credential", async () => {
  const service = await harness({ shows: bands });
  service.upstream.answer = () =>
    Response.json([{ ...event, url: "https://tickets.example/?app_id=worker-only" }]);
  const session = await service.signIn();
  const result = await service.request("GET", path, { session });
  assert.deepEqual(await result.json(), { shows: [], suppressed: [], failed: ["bandsintown"] });
  assert.equal(service.upstream.cached(), 0);
});

test("a shared cache keeps the country's filtered results separate", async () => {
  const service = await harness({ shows: bands });
  service.upstream.answer = () => Response.json([event]);
  const session = await service.signIn();
  const br = await service.request("GET", path, { session });
  assert.equal((await br.json()).shows.length, 1);
  const pt = await service.request("GET", path.replace("BR", "PT"), { session });
  assert.deepEqual(await pt.json(), { shows: [], failed: [] });
});

test("Songkick needs a grant that fits both search and calendar without caching", async () => {
  for (const grant of [
    { ...limits, spacingMs: 6000 },
    { ...limits, perDay: 1 },
  ]) {
    const service = await harness({
      shows: {
        SONGKICK_API_KEY: all.SONGKICK_API_KEY,
        SHOW_LIMITS: JSON.stringify({ songkick: { ...grant, ttlSeconds: 0 } }),
      },
    });
    const session = await service.signIn();
    assert.deepEqual(await (await service.request("GET", path, { session })).json(), {
      shows: [],
      suppressed: [],
      failed: [],
    });
    assert.deepEqual(service.upstream.calls, []);
  }
});

test("a shorter grant cannot reuse the prior deployment's longer cache", async () => {
  const prior = await harness({ shows: bands });
  prior.upstream.answer = () => Response.json([event]);
  const session = await prior.signIn();
  await prior.request("GET", path, { session });
  const current = await harness(
    {
      shows: {
        ...bands,
        SHOW_LIMITS: JSON.stringify({ bandsintown: { ...limits, ttlSeconds: 60 } }),
      },
    },
    prior.db,
  );
  Object.assign(current.upstream, { cache: prior.upstream.cache });
  current.now += 120000;
  current.upstream.answer = () => Response.json([]);
  const result = await current.request("GET", path, { session });
  assert.deepEqual(await result.json(), { shows: [], suppressed: [], failed: [] });
  assert.equal(current.upstream.calls.length, 1);
});

test("a Songkick wait that runs out the lookup deadline never starts a calendar request", async () => {
  const service = await harness({
    shows: { ...all, SHOW_LIMITS: JSON.stringify({ bandsintown: limits, songkick: limits }) },
  });
  const session = await service.signIn();
  service.upstream.answer = (url) =>
    url.includes("bandsintown.com")
      ? Response.json([event])
      : Response.json({
          resultsPage: { status: "ok", results: { artist: [{ id: 54, displayName: "Ana" }] } },
        });
  service.wait = async () => {
    service.now += 19000;
  };
  const result = await service.request("GET", path, { session });
  const body = await result.json();
  assert.equal(body.shows[0].ticketUrl, event.url);
  assert.deepEqual(body.failed, ["songkick"]);
  assert.equal(service.upstream.calls.length, 2);
});

test("a hanging Songkick calendar expires before the phone's 20-second timeout", async (t) => {
  const service = await harness({
    shows: { ...all, SHOW_LIMITS: JSON.stringify({ songkick: limits }) },
  });
  const session = await service.signIn();
  const started = Promise.withResolvers<void>();
  const calendar = Promise.withResolvers<Response>();
  service.upstream.answer = (url) => {
    if (url.includes("calendar.json")) {
      started.resolve();
      return calendar.promise;
    }
    return Response.json({
      resultsPage: { status: "ok", results: { artist: [{ id: 54, displayName: "Ana" }] } },
    });
  };
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const pending = service.request("GET", path, { session });
  await started.promise;
  t.mock.timers.tick(19000);
  assert.deepEqual(await (await pending).json(), {
    shows: [],
    suppressed: [],
    failed: ["songkick"],
  });
  calendar.resolve(Response.json({ resultsPage: { status: "ok", results: { event: [] } } }));
});
