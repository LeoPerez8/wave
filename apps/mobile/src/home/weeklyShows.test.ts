import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { afterEach, beforeEach, mock, test } from "node:test";
import { homeFollowCards, type FollowShow, type FollowedArtist } from "@wave/core";

// Home's calendar check as a release has it, over a fake service, clock and key-value store.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = Date.parse("2026-11-01T12:00:00Z");

const follow = (key: string, level: "shows" | "releases" = "shows"): FollowedArtist => ({
  key,
  name: key,
  level,
  followedAt: 1,
  deezerId: null,
  ytBrowseId: null,
});

const phone = {
  stored: new Map<string, string>(),
  account: "one@example.org" as string | null,
  follows: [follow("abba")],
  saved: [] as readonly FollowShow[],
  online: true,
  requests: 0,
  answer: async (): Promise<unknown> => complete(),
};
const complete = (keys = phone.follows.map((f) => f.key), shows: readonly FollowShow[] = []) => ({
  artistKeys: keys,
  shows,
  suppressed: [],
});
Object.assign(globalThis, { __calendarPhone: phone });

const boundary = `data:text/javascript,${encodeURIComponent(`
  import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
  import * as Context from ${JSON.stringify(import.meta.resolve("effect/Context"))};
  const phone = globalThis.__calendarPhone;
  export class LibraryStore extends Context.Service()("test/LibraryStore") {}
  const store = {
    listFollows: Effect.sync(() => phone.follows),
    followShowCache: Effect.sync(() => ({
      artists: [{ key: "abba", country: "BR", attractionId: "", checkedAt: 0, shows: phone.saved }],
      notified: [],
    })),
    saveFollowShows: (row) => Effect.sync(() => void (phone.saved = row.shows)),
  };
  export const appRuntime = {
    runPromise: (effect) => Effect.runPromise(Effect.provideService(effect, LibraryStore, store)),
  };
  export const appLog = () => {};
  export const showsConfigured = true;
  export const online = () => phone.online;
  export const askWaveService = () => (phone.requests++, phone.answer());
  export const waveSignedIn = async () => phone.account !== null;
  export const waveAccountNow = () => phone.account;
  export const WaveNative = { phoneCountry: () => "BR" };
  export const useLocalisation = () => ({ language: "en" });
  export const AppState = { addEventListener: () => ({ remove() {} }) };
  export const Storage = {
    getItemSync: (key) => phone.stored.get(key) ?? null,
    setItemSync: (key, value) => void phone.stored.set(key, value),
    removeItemSync: (key) => void phone.stored.delete(key),
  };
`)}`;
const REAL =
  /^@\/(?:lib\/persistedSetting|library\/(?:calendarCheck|followsSaved)|settings\/follow(?:Country|edArtists))$/;
let launches = 0;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    // Each launch has modules of its own, and only what was stored is left of the last one.
    if (REAL.test(specifier))
      return next(
        new URL(`../${specifier.slice(2)}.ts?launch=${launches}`, import.meta.url).href,
        context,
      );
    if (/^(?:@\/|react-native$|expo-sqlite)/.test(specifier))
      return { url: boundary, shortCircuit: true };
    return next(specifier, context);
  },
});

const launch = async () => {
  const query = `?launch=${++launches}`;
  const [{ checkWeeklyShows }, follows, { setFollowedArtistsEnabled }, { followCountry }] =
    await Promise.all([
      import(`./weeklyShows.ts${query}`) as Promise<typeof import("./weeklyShows.ts")>,
      import(`../library/followsSaved.ts${query}`) as Promise<
        typeof import("../library/followsSaved.ts")
      >,
      import(`../settings/followedArtists.ts${query}`) as Promise<
        typeof import("../settings/followedArtists.ts")
      >,
      import(`../settings/followCountry.ts${query}`) as Promise<
        typeof import("../settings/followCountry.ts")
      >,
    ]);
  return { visit: checkWeeklyShows, ...follows, setFollowedArtistsEnabled, followCountry };
};
/** How many requests [run] sends. */
const requestsIn = async (run: () => unknown): Promise<number> => {
  const before = phone.requests;
  await run();
  return phone.requests - before;
};

beforeEach(() => {
  mock.timers.enable({ apis: ["Date"], now: START });
  phone.stored.clear();
  Object.assign(phone, {
    account: "one@example.org",
    follows: [follow("abba")],
    saved: [],
    online: true,
    requests: 0,
    answer: async () => complete(),
  });
});
afterEach(() => mock.timers.reset());

test("a complete answer holds visits off for a day, and a launch in between too", async () => {
  const first = await launch();
  assert.equal(await requestsIn(first.visit), 1);
  mock.timers.setTime(START + DAY - 1);
  assert.equal(await requestsIn(first.visit), 0);
  const second = await launch();
  assert.equal(await requestsIn(second.visit), 0);
  // The account's first pull of a launch brings the follows it already had.
  second.pulledFollows(phone.follows);
  assert.equal(await requestsIn(second.visit), 0);
  mock.timers.setTime(START + DAY);
  assert.equal(await requestsIn(second.visit), 1);
  assert.equal(await requestsIn(second.visit), 0);
  const kept = [...phone.stored.values()].join();
  assert.doesNotMatch(kept, /example|abba/, "what it keeps names nobody");
});

test("a pull of the same follows while a launch compares them asks nothing", async () => {
  await (await launch()).visit();
  const next = await launch();
  assert.equal(
    await requestsIn(() => {
      const visit = next.visit();
      next.pulledFollows(phone.follows);
      return visit;
    }),
    0,
  );
  assert.equal(await requestsIn(next.visit), 0);
});

test("pulling Home down asks at once, even as a launch's visit finds its answer good", async () => {
  const app = await launch();
  await app.visit();
  assert.equal(await requestsIn(() => app.visit(true)), 1);
  const next = await launch();
  assert.equal(await requestsIn(() => Promise.all([next.visit(), next.visit(true)])), 1);
});

test("a change to the follows asks at once, now or after a restart", async () => {
  const app = await launch();
  await app.visit();
  phone.follows = [follow("abba"), follow("cher")];
  app.followSaved();
  assert.equal(await requestsIn(app.visit), 1);
  phone.follows = [follow("cher")];
  const next = await launch();
  assert.equal(await requestsIn(next.visit), 1);
  phone.follows = [follow("elis", "releases"), follow("cher")];
  assert.equal(await requestsIn((await launch()).visit), 0, "only shows-level follows count");
  // Unfollowed and undone before this launch first looked.
  const undone = await launch();
  undone.followSaved();
  assert.equal(await requestsIn(undone.visit), 1);
});

test("another account or country asks at once, and so does the way back", async () => {
  const app = await launch();
  await app.visit();
  phone.account = "two@example.org";
  phone.answer = async () => Promise.reject(new Error("offline"));
  assert.equal(await requestsIn(app.visit), 1);
  phone.answer = async () => complete();
  phone.account = "one@example.org";
  assert.equal(await requestsIn(app.visit), 1);
  phone.account = "two@example.org";
  assert.equal(await requestsIn((await launch()).visit), 1);

  const abroad = await launch();
  assert.equal(await requestsIn(abroad.visit), 0);
  // No visit in between: an artist's page may have saved that country's shows over these.
  abroad.followCountry.set("US");
  abroad.followCountry.set("BR");
  assert.equal(await requestsIn(abroad.visit), 1);
});

test("turning Followed artists back on asks at once, also after a restart", async () => {
  const app = await launch();
  await app.visit();
  app.setFollowedArtistsEnabled(false);
  app.setFollowedArtistsEnabled(true);
  assert.equal(await requestsIn(app.visit), 1);
  app.setFollowedArtistsEnabled(false);
  const next = await launch();
  next.setFollowedArtistsEnabled(true);
  assert.equal(await requestsIn(next.visit), 1);
});

test("a failed or partial answer leaves the next visit to ask", async () => {
  const app = await launch();
  phone.answer = async () => Promise.reject(new Error("offline"));
  assert.equal(await requestsIn(app.visit), 1);
  phone.answer = async () => complete([]);
  assert.equal(await requestsIn(app.visit), 1, "after a failure");
  phone.answer = async () => complete();
  assert.equal(await requestsIn(app.visit), 1, "after an answer that left a follow out");
  assert.equal(await requestsIn(app.visit), 0);
  phone.answer = async () => Promise.reject(new Error("offline"));
  assert.equal(await requestsIn(() => app.visit(true)), 1);
  assert.equal(await requestsIn(app.visit), 1, "after a pull that failed");
});

test("a launch offline keeps the day's answer", async () => {
  await (await launch()).visit();
  phone.online = false;
  const app = await launch();
  await app.visit();
  phone.online = true;
  assert.equal(await requestsIn(app.visit), 0);
});

test("a clock set back asks again instead of waiting for the old time", async () => {
  const app = await launch();
  await app.visit();
  mock.timers.setTime(START - 30 * DAY);
  assert.equal(await requestsIn(app.visit), 1);
  assert.equal(await requestsIn(app.visit), 0);
  mock.timers.setTime(START - 29 * DAY);
  assert.equal(await requestsIn(app.visit), 1);
});

test("a show that has started leaves Home from the saved shows, with no request", async () => {
  const show = (id: string, startsAt: string): FollowShow => ({
    id: `weekly:${id}`,
    artistKey: "abba",
    country: "BR",
    city: "Recife",
    venue: "Arena",
    startsAt,
    ticketUrl: "https://example.org",
  });
  const shows = [show("tonight", "2026-11-01T20:00:00Z"), show("later", "2026-12-01T20:00:00Z")];
  phone.answer = async () => complete(undefined, shows);
  const app = await launch();
  await app.visit();
  const onHome = () =>
    homeFollowCards(
      { follows: phone.follows, releases: [], shows: phone.saved, country: "BR" },
      { now: Date.now(), enabled: true, country: "BR" },
    ).showCards.map((card) => card.id);
  assert.deepEqual(onHome(), ["weekly:tonight", "weekly:later"]);
  mock.timers.setTime(START + 9 * HOUR);
  assert.equal(await requestsIn(app.visit), 0);
  assert.deepEqual(onHome(), ["weekly:later"]);
});

test.after(() => hooks.deregister());
