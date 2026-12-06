import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { LOOKS_PUBLISHED_MAX } from "@wave/core";
import { SYNC_LIMITS } from "./limits.ts";
import { type Harness, harness, push, requestAccountDeletion } from "./testing.ts";

const ANA = {
  sub: "google-sub-1",
  email: "ana@example.com",
  name: "Ana Lima",
  picture: "https://lh3.googleusercontent.com/a/ACg8ocAna=s96-c",
};
const BO = { sub: "google-sub-2", email: "bo@example.com", name: "Bo Reis", picture: undefined };

const look = (
  id: string,
  changedAt: number,
  overrides: Readonly<Record<string, unknown>> = {},
): Readonly<Record<string, unknown>> => ({
  id,
  changedAt,
  phoneId: "phone-a",
  deleted: false,
  name: `Look ${id}`,
  snapshot: '{"appearance":"dark"}',
  published: true,
  updatedAt: changedAt,
  ...overrides,
});

interface Listed {
  readonly looks: readonly {
    readonly id: string;
    readonly name: string;
    readonly snapshot: string;
    readonly author: { readonly name: string | null; readonly photoUrl: string | null };
  }[];
  readonly next: string | null;
}

/** `GET /v1/looks` with no session, as any phone asks. */
const gallery = async (service: Harness, query = "?sort=new"): Promise<Listed> => {
  const response = await service.request("GET", `/v1/looks${query}`);
  assert.equal(response.status, 200);
  return (await response.json()) as Listed;
};

describe("GET /v1/looks, the community gallery", () => {
  test("needs no session and lists only published, live Looks, newest first", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await push(service, ana, {
      looks: [
        look("night", 10),
        look("draft", 11, { published: false }),
        look("gone", 12),
        look("dawn", 30),
      ],
    });
    await push(service, ana, {
      looks: [{ id: "gone", changedAt: 13, phoneId: "p", deleted: true }],
    });
    await push(service, bo, { looks: [look("sea", 20)] });

    const listed = await gallery(service);
    assert.deepEqual(
      listed.looks.map((each) => each.name),
      ["Look dawn", "Look sea", "Look night"],
    );
    assert.equal(listed.next, null);
    assert.equal(listed.looks[0]?.snapshot, '{"appearance":"dark"}');
  });

  test("gives the author's name and photo, never the email or account id", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    await push(service, ana, { looks: [look("night", 10)] });
    const response = await service.request("GET", "/v1/looks?sort=new");
    const text = await response.text();
    const listed = JSON.parse(text) as Listed;
    assert.deepEqual(listed.looks[0]?.author, { name: "Ana Lima", photoUrl: ANA.picture });
    assert.deepEqual(Object.keys(listed.looks[0] ?? {}).toSorted(), [
      "author",
      "id",
      "name",
      "snapshot",
    ]);
    const accountId = (await service.db.execute("SELECT id FROM accounts")).rows[0]?.id;
    assert.ok(!text.includes("ana@example.com"));
    assert.ok(!text.includes(String(accountId)));
    // The Look's own id is the gallery's, not the row's.
    assert.notEqual(listed.looks[0]?.id, "night");
  });

  test("the same Look keeps its gallery id, and two accounts' Looks with one row id get two", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await push(service, ana, { looks: [look("same", 10)] });
    await push(service, bo, { looks: [look("same", 11)] });
    const first = await gallery(service);
    assert.equal(new Set(first.looks.map((each) => each.id)).size, 2);
    await push(service, ana, { looks: [look("same", 12, { name: "Renamed" })] });
    const second = await gallery(service);
    assert.deepEqual(
      second.looks.map((each) => each.id).toSorted(),
      first.looks.map((each) => each.id).toSorted(),
    );
  });

  test("updating a published Look updates it in the gallery and moves it first", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    await push(service, ana, { looks: [look("night", 10), look("dawn", 20)] });
    await push(service, ana, {
      looks: [look("night", 30, { name: "Midnight", snapshot: '{"appearance":"light"}' })],
    });
    const listed = await gallery(service);
    assert.deepEqual(
      listed.looks.map((each) => [each.name, each.snapshot]),
      [
        ["Midnight", '{"appearance":"light"}'],
        ["Look dawn", '{"appearance":"dark"}'],
      ],
    );
  });

  test("pages: each holds at most 24, and the cursor gives the next until the last", async () => {
    const service = await harness({ limits: { maxPublishedLooks: 40 } });
    const ana = await service.signIn(ANA);
    await push(service, ana, {
      looks: Array.from({ length: 30 }, (_, i) => look(`l${i}`, 100 + i)),
    });
    const first = await gallery(service);
    assert.equal(first.looks.length, 24);
    assert.equal(first.looks[0]?.name, "Look l29");
    assert.notEqual(first.next, null);
    const second = await gallery(service, `?sort=new&cursor=${first.next}`);
    assert.equal(second.looks.length, 6);
    assert.equal(second.looks.at(-1)?.name, "Look l0");
    assert.equal(second.next, null);
  });

  test("a sort or cursor it doesn't know answers 400", async () => {
    const service = await harness();
    for (const query of [
      "?sort=random",
      "?sort=new&cursor=-1",
      "?sort=new&cursor=abc",
      "?sort=popular&cursor=x",
    ]) {
      const response = await service.request("GET", `/v1/looks${query}`);
      assert.equal(response.status, 400, query);
    }
    // No sort asks for Popular.
    assert.equal((await service.request("GET", "/v1/looks")).status, 200);
  });

  test("counts against the address's rate like every request", async () => {
    const service = await harness({ limits: { maxRequestsPerAddressPerMinute: 2 } });
    const from = () =>
      service.request("GET", "/v1/looks", { headers: { "cf-connecting-ip": "203.0.113.7" } });
    assert.equal((await from()).status, 200);
    assert.equal((await from()).status, 200);
    const refused = await from();
    assert.equal(refused.status, 429);
    assert.deepEqual(await refused.json(), {
      error: "limit",
      limit: "maxRequestsPerAddressPerMinute",
    });
  });

  test("a deleted account's Looks leave the gallery", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await push(service, ana, { looks: [look("night", 10)] });
    await push(service, bo, { looks: [look("sea", 20)] });
    assert.equal((await requestAccountDeletion(service, ana, ANA)).status, 204);
    assert.deepEqual(
      (await gallery(service)).looks.map((each) => each.name),
      ["Look sea"],
    );
  });
});

/** `GET /v1/looks` with [session], as a signed-in phone asks. */
const galleryAs = async (service: Harness, session: string, query = ""): Promise<Listed> => {
  const response = await service.request("GET", `/v1/looks${query}`, { session });
  assert.equal(response.status, 200);
  return (await response.json()) as Listed;
};

describe("GET /v1/looks with a session", () => {
  test("leaves out the session account's Looks; without a session they are listed", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await push(service, ana, { looks: [look("night", 10), look("dawn", 30)] });
    await push(service, bo, { looks: [look("sea", 20)] });

    for (const query of ["", "?sort=popular", "?sort=new"]) {
      assert.deepEqual(
        (await galleryAs(service, ana, query)).looks.map((each) => each.name),
        ["Look sea"],
        query,
      );
      assert.deepEqual(
        (await galleryAs(service, bo, query)).looks.map((each) => each.name).toSorted(),
        ["Look dawn", "Look night"],
        query,
      );
    }
    assert.deepEqual((await gallery(service, "")).looks.map((each) => each.name).toSorted(), [
      "Look dawn",
      "Look night",
      "Look sea",
    ]);
  });

  test("pages stay full: the account's own Looks don't take a place on any page", async () => {
    const service = await harness({ limits: { maxPublishedLooks: 40 } });
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    // Ana's are the newest, so without the filter they would fill the first page.
    await push(service, bo, {
      looks: Array.from({ length: 30 }, (_, i) => look(`b${i}`, 100 + i)),
    });
    await push(service, ana, {
      looks: Array.from({ length: 30 }, (_, i) => look(`a${i}`, 500 + i)),
    });
    for (const sort of ["popular", "new"]) {
      const first = await galleryAs(service, ana, `?sort=${sort}`);
      assert.equal(first.looks.length, 24, sort);
      assert.ok(
        first.looks.every((each) => each.name.startsWith("Look b")),
        sort,
      );
      assert.notEqual(first.next, null, sort);
      const second = await galleryAs(service, ana, `?sort=${sort}&cursor=${first.next}`);
      assert.equal(second.looks.length, 6, sort);
      assert.ok(
        second.looks.every((each) => each.name.startsWith("Look b")),
        sort,
      );
      assert.equal(second.next, null, sort);
      assert.equal(new Set([...first.looks, ...second.looks].map((each) => each.id)).size, 30);
    }
  });

  test("an answer for a session is private, one with none stays public", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const signedIn = await service.request("GET", "/v1/looks", { session: ana });
    assert.equal(signedIn.headers.get("cache-control"), "private, no-store");
    const signedOut = await service.request("GET", "/v1/looks");
    assert.equal(signedOut.headers.get("cache-control"), "public, max-age=60");
  });

  test("the public answer varies by Authorization, so a cache never hands it to a session", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const signedOut = await service.request("GET", "/v1/looks");
    assert.equal(signedOut.headers.get("vary"), "authorization");
    const signedIn = await service.request("GET", "/v1/looks", { session: ana });
    assert.equal(signedIn.headers.get("vary"), "authorization");
  });

  test("a session that isn't one is refused, not listed as signed out", async () => {
    const service = await harness();
    const response = await service.request("GET", "/v1/looks", {
      headers: { authorization: `Bearer ${"x".repeat(43)}` },
    });
    assert.equal(response.status, 401);
  });
});

/** `POST /v1/looks/apply` for the gallery Look [id]: by [session]'s account, or by [applier] signed out. */
const apply = (
  service: Harness,
  id: string,
  by: { readonly session: string } | { readonly applier: string },
): Promise<Response> =>
  "session" in by
    ? service.request("POST", "/v1/looks/apply", { session: by.session, json: { look: id } })
    : service.request("POST", "/v1/looks/apply", { json: { look: id, applier: by.applier } });

/** The gallery's Look names under [sort], in its order. */
const names = async (service: Harness, sort = "popular"): Promise<readonly string[]> =>
  (await gallery(service, `?sort=${sort}`)).looks.map((each) => each.name);

/** The gallery id of the Look called [name]. */
const idOf = async (service: Harness, name: string): Promise<string> => {
  const found = (await gallery(service, "?sort=new")).looks.find((each) => each.name === name);
  assert.ok(found, name);
  return found.id;
};

const PHONE_1 = "phone-applier-0000000001";
const PHONE_2 = "phone-applier-0000000002";
const PHONE_3 = "phone-applier-0000000003";

describe("POST /v1/looks/apply and the Popular sort", () => {
  test("Popular is the default: most different appliers first, then newest", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await push(service, ana, { looks: [look("night", 10), look("dawn", 20), look("dusk", 25)] });
    await push(service, bo, { looks: [look("sea", 30)] });
    assert.deepEqual(await names(service), ["Look sea", "Look dusk", "Look dawn", "Look night"]);

    const night = await idOf(service, "Look night");
    const dawn = await idOf(service, "Look dawn");
    for (const applier of [PHONE_1, PHONE_2]) {
      assert.equal((await apply(service, night, { applier })).status, 204);
    }
    assert.equal((await apply(service, dawn, { session: bo })).status, 204);

    assert.deepEqual(await names(service), ["Look night", "Look dawn", "Look sea", "Look dusk"]);
    assert.deepEqual(
      (await gallery(service, "")).looks.map((each) => each.name),
      ["Look night", "Look dawn", "Look sea", "Look dusk"],
    );
    // New is still newest first.
    assert.deepEqual(await names(service, "new"), [
      "Look sea",
      "Look dusk",
      "Look dawn",
      "Look night",
    ]);
  });

  test("an applier counts once per Look however often it applies", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await push(service, ana, { looks: [look("night", 10), look("dawn", 20)] });
    const night = await idOf(service, "Look night");
    const dawn = await idOf(service, "Look dawn");
    for (let i = 0; i < 3; i++) {
      assert.equal((await apply(service, night, { applier: PHONE_1 })).status, 204);
      assert.equal((await apply(service, night, { session: bo })).status, 204);
    }
    for (const applier of [PHONE_2, PHONE_3]) await apply(service, dawn, { applier });
    await apply(service, dawn, { applier: PHONE_1 });
    // Night: 2 appliers (6 taps); Dawn: 3.
    assert.deepEqual(await names(service), ["Look dawn", "Look night"]);
  });

  test("the author's own applies don't count", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await push(service, ana, { looks: [look("night", 10)] });
    await push(service, bo, { looks: [look("sea", 20)] });
    const night = await idOf(service, "Look night");
    const sea = await idOf(service, "Look sea");
    for (let i = 0; i < 2; i++)
      assert.equal((await apply(service, night, { session: ana })).status, 204);
    await apply(service, sea, { applier: PHONE_1 });
    assert.deepEqual(await names(service), ["Look sea", "Look night"]);
    const kept = await service.db.execute("SELECT count(*) AS n FROM look_applies");
    assert.equal(Number(kept.rows[0]?.n), 1);
  });

  test("the count is never answered, only used to sort", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    await push(service, ana, { looks: [look("night", 10)] });
    const night = await idOf(service, "Look night");
    const applied = await apply(service, night, { applier: PHONE_1 });
    assert.equal(applied.status, 204);
    assert.equal(await applied.text(), "");
    const listed = await gallery(service);
    assert.deepEqual(Object.keys(listed.looks[0] ?? {}).toSorted(), [
      "author",
      "id",
      "name",
      "snapshot",
    ]);
  });

  test("a Look that isn't published, or an applier id that can't be one, is refused", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    await push(service, ana, { looks: [look("night", 10)] });
    const night = await idOf(service, "Look night");
    assert.equal((await apply(service, "0".repeat(32), { applier: PHONE_1 })).status, 404);
    await push(service, ana, { looks: [look("night", 11, { published: false })] });
    assert.equal((await apply(service, night, { applier: PHONE_1 })).status, 404);
    await push(service, ana, { looks: [look("night", 12)] });
    assert.equal((await apply(service, night, { applier: "short" })).status, 400);
    const noApplier = await service.request("POST", "/v1/looks/apply", { json: { look: night } });
    assert.equal(noApplier.status, 400);
    const noLook = await service.request("POST", "/v1/looks/apply", {
      json: { applier: PHONE_1 },
    });
    assert.equal(noLook.status, 400);
    assert.equal((await apply(service, night, { applier: PHONE_1 })).status, 204);
  });

  test("a session that isn't one is refused, not counted as signed out", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    await push(service, ana, { looks: [look("night", 10)] });
    const night = await idOf(service, "Look night");
    const response = await service.request("POST", "/v1/looks/apply", {
      headers: { authorization: `Bearer ${"x".repeat(43)}` },
      json: { look: night, applier: PHONE_1 },
    });
    assert.equal(response.status, 401);
  });

  test("counts against the address's rate and the body size like every request", async () => {
    const service = await harness({ limits: { maxRequestsPerAddressPerMinute: 2 } });
    const ana = await service.signIn(ANA);
    await push(service, ana, { looks: [look("night", 10)] });
    const night = await idOf(service, "Look night");
    const big = await service.request("POST", "/v1/looks/apply", {
      json: { look: night, applier: PHONE_1, padding: "x".repeat(SYNC_LIMITS.maxBodyBytes) },
    });
    assert.equal(big.status, 413);
    const from = () =>
      service.request("POST", "/v1/looks/apply", {
        headers: { "cf-connecting-ip": "203.0.113.9" },
        json: { look: night, applier: PHONE_1 },
      });
    assert.equal((await from()).status, 204);
    assert.equal((await from()).status, 204);
    assert.equal((await from()).status, 429);
  });

  test("deleting an account removes its applies and the applies to its Looks", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    const cy = await service.signIn({ ...BO, sub: "google-sub-3", email: "cy@example.com" });
    await push(service, ana, { looks: [look("night", 10)] });
    await push(service, bo, { looks: [look("sea", 20), look("bay", 15)] });
    const night = await idOf(service, "Look night");
    const sea = await idOf(service, "Look sea");
    const bay = await idOf(service, "Look bay");
    // Ana applied Bo's Bay; phones applied Ana's Night; Cy applied Bo's Sea.
    await apply(service, bay, { session: ana });
    await apply(service, night, { applier: PHONE_1 });
    await apply(service, night, { applier: PHONE_2 });
    await apply(service, sea, { session: cy });
    const count = async () =>
      Number((await service.db.execute("SELECT count(*) AS n FROM look_applies")).rows[0]?.n);
    assert.equal(await count(), 4);

    assert.equal((await requestAccountDeletion(service, ana, ANA)).status, 204);
    // Ana's own apply of Bay, and the two applies to Night, are gone.
    assert.equal(await count(), 1);
    assert.deepEqual(await names(service), ["Look sea", "Look bay"]);
  });
});

describe(`at most ${LOOKS_PUBLISHED_MAX} published Looks per account`, () => {
  test("a push publishing the 21st is refused whole with 413, and unpublishing one makes room", async () => {
    const service = await harness();
    const ana = await service.signIn(ANA);
    await push(service, ana, {
      looks: Array.from({ length: LOOKS_PUBLISHED_MAX }, (_, i) => look(`l${i}`, 10 + i)),
    });
    const refused = await service.request("POST", "/v1/push", {
      session: ana,
      json: { looks: [look("one-more", 100)], favorites: [] },
    });
    assert.equal(refused.status, 413);
    assert.deepEqual(await refused.json(), { error: "limit", limit: "maxPublishedLooks" });
    assert.equal((await gallery(service)).looks.length, LOOKS_PUBLISHED_MAX);

    // Saved but not published still goes up.
    await push(service, ana, { looks: [look("one-more", 101, { published: false })] });
    // A Look already published can be renamed at the limit.
    await push(service, ana, { looks: [look("l0", 102, { name: "Renamed" })] });
    await push(service, ana, { looks: [look("l1", 103, { published: false })] });
    await push(service, ana, { looks: [look("one-more", 104)] });
    assert.equal((await gallery(service)).looks[0]?.name, "Look one-more");
  });

  test("each account has its own limit", async () => {
    const service = await harness({ limits: { maxPublishedLooks: 1 } });
    const ana = await service.signIn(ANA);
    const bo = await service.signIn(BO);
    await push(service, ana, { looks: [look("a", 10)] });
    await push(service, bo, { looks: [look("b", 11)] });
    assert.equal((await gallery(service)).looks.length, 2);
  });
});
