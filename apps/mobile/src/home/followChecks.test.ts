import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import * as Effect from "effect/Effect";

const boundary = `data:text/javascript,${encodeURIComponent(`
  import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
  import * as Context from ${JSON.stringify(import.meta.resolve("effect/Context"))};
  export class LibraryStore extends Context.Service()("test/LibraryStore") {}
  export class YtMusic extends Context.Service()("test/YtMusic") {}
  export const logs = [];
  export const appLog = (level, tag, line) => logs.push([level, tag, line]);
  export let refreshes = 0;
  export const reset = () => {
    refreshes = 0;
    logs.length = 0;
    WaveAccount.status = "signedIn";
    WaveAccount.calls.length = 0;
    showChecksToday.value = null;
  };
  export const showChecksToday = {
    value: null,
    get: () => showChecksToday.value,
    set: (value) => { showChecksToday.value = value; },
  };
  export const calendarCheck = {
    value: null,
    get: () => calendarCheck.value,
    set: (value) => { calendarCheck.value = value; },
  };
  export const forgetCalendarCheck = () => calendarCheck.set(null);
  export const readHomeFollow = async () => { refreshes++; throw new Error("cache unavailable"); };
  export const followedArtistsEnabled = () => true;
  export const currentFollowCountry = () => "BR";
  export const showsConfigured = true;
  export const WaveAccount = {
    status: "signedIn",
    calls: [],
    answer: (path) => ({
      status: 200,
      body: JSON.stringify(
        path.includes("/attractions")
          ? { _embedded: { attractions: [{ id: "K1", name: "ABBA", classifications: [{ segment: { name: "Music" } }] }] } }
          : { page: { totalElements: 0 } },
      ),
    }),
    session: async () => ({ status: WaveAccount.status }),
    request: async (method, path, body) => {
      WaveAccount.calls.push(method + " " + path);
      return WaveAccount.answer(path);
    },
  };
  export const waveSignedIn = async () => (await WaveAccount.session()).status === "signedIn";
  export const waveAccountNow = () => WaveAccount.status === "signedIn" ? "test" : null;
  export const waveAccountErrorCode = (error) =>
    typeof error?.code === "string" && error.code.startsWith("ERR_WAVE_") ? error.code : null;
  export const ytMusicEnabled = () => false;
  export const dontPlayExplicit = () => false;
  export const online = () => true;
  export const WaveNative = {};
  export const currentLocalisation = () => ({});
  export const settledTurnEffect = Effect.void;
  export const freeTurnEffect = Effect.void;
  export const namedWork = () => (effect) => effect;
  export const withSearchTurn = (_kind, _query, read) => read;
  export const appRuntime = {};
  export const rereadHiddenReleasesForYou = async () => {};
  export const offerUndo = async () => {};
`)}`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    // The real request helper, over the fake native module.
    if (specifier === "@/sync/askWaveService")
      return next(new URL("../sync/askWaveService.ts", import.meta.url).href, context);
    if (specifier === "@/library/followsSaved")
      return next(new URL("../library/followsSaved.ts", import.meta.url).href, context);
    if (specifier.startsWith("@/") || specifier === "./knownHomeFollow")
      return { url: boundary, shortCircuit: true };
    if (specifier.startsWith("./") && !specifier.endsWith(".ts") && !specifier.endsWith(".js"))
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const { checkFollowShows } = await import("./followShows.ts");
const { checkFollowReleases } = await import("./followReleases.ts");
const { checkWeeklyShows } = await import("./weeklyShows.ts");
const changes = await import("../library/followsSaved.ts");
const io = await import(boundary);
hooks.deregister();

test("cache read failures leave checks successful; nothing due performs no feed refresh", async () => {
  const follow = {
    key: "abba",
    name: "ABBA",
    level: "shows",
    followedAt: Date.now(),
    deezerId: 1,
    ytBrowseId: null,
  };
  let showsAt = 0;
  let releasesAt = 0;
  let releaseSaves = 0;
  const store = {
    listFollows: Effect.succeed([follow]),
    followShowCache: Effect.sync(() => ({
      artists: [{ key: "abba", attractionId: "K1", country: "BR", checkedAt: showsAt, shows: [] }],
      notified: [],
    })),
    followReleaseCache: Effect.sync(() => ({
      artists: [{ key: "abba", checkedAt: releasesAt, releases: [] }],
      hidden: [],
    })),
    getFollow: () => Effect.succeed(follow),
    saveFollowShows: (row: { checkedAt: number }) =>
      Effect.sync(() => {
        showsAt = row.checkedAt;
      }),
    saveFollowReleases: (_key: string, _releases: unknown, at: number) =>
      Effect.sync(() => {
        releasesAt = at;
        releaseSaves++;
      }),
  };
  const run = (effect: Effect.Effect<unknown, unknown, unknown>) =>
    Effect.runPromise(
      effect.pipe(
        Effect.provideService(io.LibraryStore, store),
        Effect.provideService(io.YtMusic, {}),
      ) as Effect.Effect<unknown, unknown>,
    );
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string) => {
    assert.ok(!url.includes("ticketmaster"), "Ticketmaster is asked only through the sync service");
    return { ok: true, json: async () => ({ data: [] }) };
  }) as unknown as typeof fetch;
  try {
    io.reset();
    assert.equal(await run(checkFollowShows()), true);
    assert.equal(io.refreshes, 1);
    assert.equal(await run(checkFollowReleases(false)), true);
    assert.equal(releaseSaves, 1);
    assert.equal(io.refreshes, 2);
    assert.equal(await run(checkFollowReleases(false)), false);
    assert.equal(await run(checkFollowShows()), false);
    assert.equal(io.refreshes, 2, "no redundant full feed reads when nothing changed");
    releasesAt = 0;
    assert.equal(await run(checkFollowReleases(false, "home", false)), true);
    assert.equal(io.refreshes, 2, "Home owns its one visit refresh");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

/** A store of [follows] at shows, recording the shows each check saves. */
const showsStore = (
  follows: readonly { key: string; name: string; attractionId?: string; checkedAt?: number }[],
) => {
  const saved: string[] = [];
  const rows = follows.flatMap((f) =>
    f.attractionId === undefined
      ? []
      : [{ key: f.key, attractionId: f.attractionId, country: "BR", checkedAt: f.checkedAt ?? 0 }],
  );
  const store = {
    listFollows: Effect.succeed(
      follows.map((f) => ({
        key: f.key,
        name: f.name,
        level: "shows",
        followedAt: 1,
        deezerId: 1,
        ytBrowseId: null,
      })),
    ),
    followShowCache: Effect.sync(() => ({
      artists: rows.map((row) => ({ ...row, shows: [] })),
      notified: [],
    })),
    getFollow: (name: string) =>
      Effect.succeed({
        key: name.toLowerCase(),
        name,
        level: "shows",
        followedAt: 1,
        deezerId: 1,
        ytBrowseId: null,
      }),
    saveFollowShows: (row: {
      key: string;
      attractionId: string;
      country: string;
      checkedAt: number;
    }) =>
      Effect.sync(() => {
        if (row.checkedAt > 0) saved.push(row.key);
        const kept = { key: row.key, attractionId: row.attractionId, country: row.country };
        const index = rows.findIndex((r) => r.key === row.key);
        if (index === -1) rows.push({ ...kept, checkedAt: row.checkedAt });
        else rows[index] = { ...kept, checkedAt: row.checkedAt };
      }),
  };
  const run = (effect: Effect.Effect<unknown, unknown, unknown>) =>
    Effect.runPromise(
      effect.pipe(Effect.provideService(io.LibraryStore, store)) as Effect.Effect<unknown, unknown>,
    );
  return { saved, run };
};

test("Home shares a calendar read across visits even with a fresh empty provider check", async () => {
  io.reset();
  const { saved, run } = showsStore([
    { key: "abba", name: "ABBA", attractionId: "K1", checkedAt: Date.now() },
  ]);
  const answer = io.WaveAccount.answer;
  io.appRuntime.runPromise = run;
  try {
    io.WaveAccount.answer = () => ({ status: 503, body: "{}" });
    assert.equal(await checkWeeklyShows(), false);
    const show = {
      id: "weekly:arena",
      artistKey: "abba",
      country: "BR",
      city: "Recife",
      venue: "Arena",
      startsAt: "2099-02-01T20:00:00-03:00",
      ticketUrl: "https://example.org",
    };
    io.WaveAccount.answer = () => ({
      status: 200,
      body: JSON.stringify({ artistKeys: ["abba"], shows: [show], suppressed: [] }),
    });
    assert.deepEqual(await Promise.all([checkWeeklyShows(), checkWeeklyShows()]), [true, true]);
    assert.equal(await checkWeeklyShows(), false);
    assert.deepEqual(saved, ["abba"]);
    assert.deepEqual(io.WaveAccount.calls, ["GET /v1/shows/calendar", "GET /v1/shows/calendar"]);
    changes.followSaved();
    const beforeChange = checkWeeklyShows();
    changes.followSaved();
    await Promise.all([beforeChange, checkWeeklyShows()]);
    assert.equal(io.WaveAccount.calls.length, 4, "recheck after the in-flight follow change");
    await checkWeeklyShows();
    assert.equal(io.WaveAccount.calls.length, 4, "the new follow set is now current");
    const follow = {
      key: "abba",
      name: "ABBA",
      level: "shows" as const,
      followedAt: 1,
      deezerId: null,
      ytBrowseId: null,
    };
    const other = { ...follow, key: "cher", name: "Cher" };
    changes.pulledFollows([follow, { ...other, level: "releases" }]);
    await checkWeeklyShows();
    assert.equal(io.WaveAccount.calls.length, 4, "a pulled release-only follow keeps the cooldown");
    changes.pulledFollows([follow, other]);
    io.appRuntime.runPromise = showsStore([follow, other]).run;
    io.WaveAccount.answer = () => ({
      status: 200,
      body: JSON.stringify({ artistKeys: ["abba", "cher"], shows: [show], suppressed: [] }),
    });
    await checkWeeklyShows();
    assert.equal(
      io.WaveAccount.calls.length,
      5,
      "a pulled shows-level follow bypasses the cooldown",
    );
    changes.pulledFollows([other, follow]);
    await checkWeeklyShows();
    assert.equal(io.WaveAccount.calls.length, 5, "reordering the same artists keeps the cooldown");
    await Promise.all([checkWeeklyShows(true), checkWeeklyShows(true)]);
    assert.equal(
      io.WaveAccount.calls.length,
      6,
      "manual pulls bypass cooldown and share a request",
    );
    io.WaveAccount.answer = () => {
      throw new Error("sensitive diagnostic https://example.org");
    };
    assert.equal(await checkWeeklyShows(true), false);
    const lines = JSON.stringify(io.logs);
    assert.match(lines, /WaveShows/);
    assert.match(lines, /HTTP 503/);
    assert.match(lines, /pull.*local=2 covered=2 received=1 saved=1/);
    assert.match(lines, /pull.*request failed/);
    assert.doesNotMatch(lines, /sensitive|abba|cher|https|Recife|Arena/i);
  } finally {
    io.WaveAccount.answer = answer;
    delete io.appRuntime.runPromise;
  }
});

test("a show check asks the sync service's Ticketmaster routes with the Wave account's session", async () => {
  io.reset();
  const { saved, run } = showsStore([{ key: "abba", name: "ABBA" }]);
  assert.equal(await run(checkFollowShows("background", false)), true);
  assert.deepEqual(io.WaveAccount.calls, [
    "GET /v1/ticketmaster/attractions?keyword=ABBA",
    "GET /v1/ticketmaster/events?attractionId=K1&countryCode=BR",
    "GET /v1/shows?artist=ABBA&countryCode=BR",
  ]);
  assert.deepEqual(saved, ["abba"]);
});

test("signed out, a show check stops quietly before any request", async () => {
  io.reset();
  io.WaveAccount.status = "signedOut";
  const { saved, run } = showsStore([{ key: "abba", name: "ABBA", attractionId: "K1" }]);
  assert.equal(await run(checkFollowShows("background", false)), false);
  assert.deepEqual(io.WaveAccount.calls, []);
  assert.deepEqual(saved, []);
});

test("a session that ends during a show check stops it: no other artist is asked", async () => {
  io.reset();
  const answer = io.WaveAccount.answer;
  io.WaveAccount.answer = () => {
    throw Object.assign(new Error("Your Wave session ended"), { code: "ERR_WAVE_SESSION_ENDED" });
  };
  try {
    const { saved, run } = showsStore([
      { key: "abba", name: "ABBA", attractionId: "K1" },
      { key: "aurora", name: "Aurora", attractionId: "K2" },
    ]);
    assert.equal(await run(checkFollowShows("background", false)), false);
    assert.deepEqual(io.WaveAccount.calls, [
      "GET /v1/ticketmaster/events?attractionId=K1&countryCode=BR",
    ]);
    assert.deepEqual(saved, []);
  } finally {
    io.WaveAccount.answer = answer;
  }
});

test("a refused or failed answer from the service leaves that artist for the next check", async () => {
  io.reset();
  const answer = io.WaveAccount.answer;
  io.WaveAccount.answer = (path: string) =>
    path.includes("K1") ? { status: 502, body: '{"error":"upstream_failed"}' } : answer(path);
  try {
    const { saved, run } = showsStore([
      { key: "abba", name: "ABBA", attractionId: "K1" },
      { key: "aurora", name: "Aurora", attractionId: "K2" },
    ]);
    assert.equal(await run(checkFollowShows("background", false)), true);
    assert.deepEqual(saved, ["aurora"]);
  } finally {
    io.WaveAccount.answer = answer;
  }
});

test("a show check asks never-checked artists first, then the oldest check first", async () => {
  io.reset();
  const hour = 3_600_000;
  const { saved, run } = showsStore([
    { key: "abba", name: "ABBA", attractionId: "K1", checkedAt: Date.now() - 30 * hour },
    { key: "aurora", name: "Aurora", attractionId: "K2", checkedAt: Date.now() - 48 * hour },
    { key: "cher", name: "Cher", attractionId: "K3" },
  ]);
  assert.equal(await run(checkFollowShows("background", false)), true);
  assert.deepEqual(saved, ["cher", "aurora", "abba"]);
});

test("a limit refusal from the service stops the whole check: no other artist is asked", async () => {
  io.reset();
  const answer = io.WaveAccount.answer;
  io.WaveAccount.answer = () => ({
    status: 429,
    body: '{"error":"limit","limit":"maxTicketmasterEventLookupsPerDay"}',
  });
  try {
    const { saved, run } = showsStore([
      { key: "abba", name: "ABBA", attractionId: "K1" },
      { key: "aurora", name: "Aurora", attractionId: "K2" },
    ]);
    assert.equal(await run(checkFollowShows("background", false)), false);
    assert.deepEqual(io.WaveAccount.calls, [
      "GET /v1/ticketmaster/events?attractionId=K1&countryCode=BR",
    ]);
    assert.deepEqual(saved, []);
  } finally {
    io.WaveAccount.answer = answer;
  }
});

test("a show check asks 200 artists a UTC day at most, then stops without asking", async () => {
  io.reset();
  const day = Math.floor(Date.now() / (24 * 3_600_000));
  io.showChecksToday.value = { day, count: 199 };
  const { saved, run } = showsStore([
    { key: "abba", name: "ABBA", attractionId: "K1" },
    { key: "aurora", name: "Aurora", attractionId: "K2" },
  ]);
  assert.equal(await run(checkFollowShows("background", false)), true);
  assert.deepEqual(saved, ["abba"]);
  assert.deepEqual(io.showChecksToday.value, { day, count: 200 });
  assert.equal(await run(checkFollowShows("background", false)), false);
  assert.equal(io.WaveAccount.calls.length, 2);

  io.showChecksToday.value = { day: day - 1, count: 200 };
  assert.equal(await run(checkFollowShows("background", false)), true);
  assert.deepEqual(saved, ["abba", "aurora"]);
  assert.deepEqual(io.showChecksToday.value, { day, count: 1 });
});
