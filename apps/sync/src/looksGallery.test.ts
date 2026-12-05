import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { LOOKS_PUBLISHED_MAX } from "@wave/core";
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
    for (const query of ["?sort=random", "?sort=new&cursor=-1", "?sort=new&cursor=abc"]) {
      const response = await service.request("GET", `/v1/looks${query}`);
      assert.equal(response.status, 400, query);
    }
    // No sort asks for the newest.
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
