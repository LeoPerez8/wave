import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  type Harness,
  harness,
  orbitSummary as summary,
  requestAccountDeletion,
} from "./testing.ts";

const DAY = 86_400_000;

const ANA = { sub: "google-sub-1", email: "ana@example.com", name: "Ana Souza" };
const BO = {
  sub: "google-sub-2",
  email: "bo@example.com",
  name: "Bo Lima",
  picture: "https://lh3.googleusercontent.com/a/bo=s96-c",
};
const CAI = { sub: "google-sub-3", email: "cai@example.com", name: "Cai" };

/** The service's id of the account signed in with [sub]. */
const accountId = async (service: Harness, sub: string): Promise<string> =>
  String(
    (
      await service.db.execute({
        sql: "SELECT id FROM accounts WHERE google_sub = ?",
        args: [sub],
      })
    ).rows[0]?.id,
  );

/** What `GET /v1/orbits` answers [session]. */
const orbitsSeenBy = async (service: Harness, session: string): Promise<unknown> => {
  const response = await service.request("GET", "/v1/orbits", { session });
  assert.equal(response.status, 200);
  return response.json();
};

const putOrbit = (service: Harness, session: string, json: unknown): Promise<Response> =>
  service.request("PUT", "/v1/orbit", { session, json });

describe("public orbit summaries", () => {
  test("a summary put by one account is served to another, with its name and photo", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    const bos = summary(service.now - DAY, "Bo");
    assert.equal((await putOrbit(service, bo, bos)).status, 204);

    assert.deepEqual(await orbitsSeenBy(service, ana), {
      orbits: [
        {
          accountId: await accountId(service, BO.sub),
          name: "Bo Lima",
          photoUrl: BO.picture,
          summary: bos,
        },
      ],
    });
  });

  test("an account is never served its own summary", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    await putOrbit(service, ana, summary(service.now));
    assert.deepEqual(await orbitsSeenBy(service, ana), { orbits: [] });
    const anasOtherPhone = await service.signIn(ANA);
    assert.deepEqual(await orbitsSeenBy(service, anasOtherPhone), { orbits: [] });
  });

  test("a new summary replaces the one kept", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await putOrbit(service, bo, summary(service.now - 2 * DAY, "Bo"));
    const newer = summary(service.now, "Bo");
    assert.equal((await putOrbit(service, bo, newer)).status, 204);
    const served = (await orbitsSeenBy(service, ana)) as {
      orbits: { summary: unknown }[];
    };
    assert.deepEqual(
      served.orbits.map((orbit) => orbit.summary),
      [newer],
    );
  });

  test("DELETE takes the account's summary off, and only its own", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    const cai = await service.signIn(CAI);
    await putOrbit(service, bo, summary(service.now, "Bo"));
    await putOrbit(service, cai, summary(service.now, "Cai"));
    for (let i = 0; i < 2; i++) {
      const removed = await service.request("DELETE", "/v1/orbit", { session: bo });
      assert.equal(removed.status, 204);
    }
    const served = (await orbitsSeenBy(service, ana)) as { orbits: { name: string }[] };
    assert.deepEqual(
      served.orbits.map((orbit) => orbit.name),
      ["Cai"],
    );
  });

  test("a summary is served for 14 days after it was put, whatever its phone's clock said", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    const cai = await service.signIn(CAI);
    // Bo's phone runs a month slow and Cai's a month fast: the service goes by its own clock.
    await putOrbit(service, bo, summary(service.now - 30 * DAY, "Bo"));
    await putOrbit(service, cai, summary(service.now + 30 * DAY, "Cai"));
    const names = async (): Promise<string[]> =>
      ((await orbitsSeenBy(service, ana)) as { orbits: { name: string }[] }).orbits
        .map((orbit) => orbit.name)
        .toSorted();
    assert.deepEqual(await names(), ["Bo Lima", "Cai"]);
    service.now += 14 * DAY;
    await putOrbit(service, cai, summary(service.now + 30 * DAY, "Cai"));
    assert.deepEqual(await names(), ["Bo Lima", "Cai"]);
    service.now += 1;
    assert.deepEqual(await names(), ["Cai"]);
    service.now += 14 * DAY;
    assert.deepEqual(await names(), []);
  });

  test("an account without a name isn't served: nobody could tell it apart", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const nameless = await service.signIn({ sub: "google-sub-4", email: "dee@example.com" });
    const bo = await service.signIn(BO);
    await putOrbit(service, nameless, summary(service.now, "Dee"));
    await putOrbit(service, bo, summary(service.now, "Bo"));
    const served = (await orbitsSeenBy(service, ana)) as { orbits: { name: string }[] };
    assert.deepEqual(
      served.orbits.map((orbit) => orbit.name),
      ["Bo Lima"],
    );
  });

  test("a body past 64 KiB is refused, and the summary kept stays", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    const kept = summary(service.now, "Bo");
    await putOrbit(service, bo, kept);
    const padded = { ...summary(service.now, "Bo"), padding: "x".repeat(64 * 1024) };
    const refused = await putOrbit(service, bo, padded);
    assert.equal(refused.status, 413);
    assert.deepEqual(await refused.json(), { error: "limit", limit: "maxOrbitSummaryBytes" });
    const served = (await orbitsSeenBy(service, ana)) as { orbits: { summary: unknown }[] };
    assert.deepEqual(
      served.orbits.map((orbit) => orbit.summary),
      [kept],
    );
  });

  test("a malformed summary is refused, and the summary kept stays", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    const kept = summary(service.now, "Bo");
    await putOrbit(service, bo, kept);
    const good = summary(service.now, "Bo");
    for (const [why, init] of [
      ["not JSON", { body: "{not json" }],
      ["no body", {}],
      ["a list", { json: [good] }],
      ["8 orbit songs", { json: { ...good, orbit: good.orbit.slice(0, 8) } }],
      ["no taste", { json: { ...good, taste: undefined } }],
      ["a time that isn't one", { json: { ...good, at: "yesterday" } }],
      [
        "301 taste songs",
        {
          json: {
            ...good,
            taste: {
              ...good.taste,
              songs: Array.from({ length: 301 }, (_, n) => [`yt:v${n}`, 1]),
            },
          },
        },
      ],
    ] as const) {
      const response = await service.request("PUT", "/v1/orbit", { session: bo, ...init });
      assert.equal(response.status, 400, why);
      assert.equal(((await response.json()) as { error: string }).error, "bad_request", why);
    }
    const served = (await orbitsSeenBy(service, ana)) as { orbits: { summary: unknown }[] };
    assert.deepEqual(
      served.orbits.map((orbit) => orbit.summary),
      [kept],
    );
  });

  test("every route needs a session", async () => {
    const service = await harness();
    for (const [method, path] of [
      ["PUT", "/v1/orbit"],
      ["DELETE", "/v1/orbit"],
      ["GET", "/v1/orbits"],
    ] as const) {
      const body = method === "PUT" ? { json: summary(service.now) } : {};
      const response = await service.request(method, path, body);
      assert.equal(response.status, 401, `${method} ${path}`);
    }
  });

  test("an account's summary goes with the account", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await putOrbit(service, ana, summary(service.now));
    await putOrbit(service, bo, summary(service.now, "Bo"));
    assert.equal(
      (await requestAccountDeletion(service, bo, { sub: BO.sub, email: BO.email })).status,
      204,
    );
    assert.deepEqual(await orbitsSeenBy(service, ana), { orbits: [] });
    const cai = await service.signIn(CAI);
    const served = (await orbitsSeenBy(service, cai)) as { orbits: { name: string }[] };
    assert.deepEqual(
      served.orbits.map((orbit) => orbit.name),
      ["Ana Souza"],
    );
  });
});
