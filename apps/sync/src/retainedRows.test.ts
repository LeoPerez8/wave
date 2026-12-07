import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { favorite, harness, pull, push } from "./testing.ts";

const tombstone = (id: string, changedAt = 2) => ({
  id,
  changedAt,
  phoneId: "phone-a",
  deleted: true,
});

describe("retained sync rows", () => {
  test("legacy rows above quota allow non-growing changes while refusing more retained IDs", async () => {
    const legacy = await harness({ limits: { maxFavorites: 3 } });
    const session = await legacy.signIn();
    await push(legacy, session, {
      favorites: [favorite("a", 1), tombstone("b"), favorite("c", 1)],
    });
    const service = await harness({ limits: { maxFavorites: 2 } }, legacy.db);
    await push(service, session, {
      favorites: [favorite("a", 3), favorite("b", 3), tombstone("c", 3)],
    });
    const before = await pull(service, session);
    assert.deepEqual(before.favorites.map((row) => [row.id, row.deleted]), [
      ["a", false],
      ["b", false],
      ["c", true],
    ]);
    for (const row of [favorite("d", 4), tombstone("d", 4)]) {
      const refused = await service.request("POST", "/v1/push", {
        session,
        json: { favorites: [row] },
      });
      assert.equal(refused.status, 413);
      assert.deepEqual(await refused.json(), { error: "limit", limit: "maxFavorites" });
      assert.deepEqual(await pull(service, session), before);
    }
  });

  test("a deletion-only batch cannot add an ID past capacity", async () => {
    const service = await harness({ limits: { maxFavorites: 2 } });
    const session = await service.signIn();
    await push(service, session, { favorites: [favorite("a", 1), tombstone("b")] });
    const before = await pull(service, session);
    const refused = await service.request("POST", "/v1/push", {
      session,
      json: { favorites: [tombstone("c")] },
    });
    assert.equal(refused.status, 413);
    assert.deepEqual(await refused.json(), { error: "limit", limit: "maxFavorites" });
    assert.deepEqual(await pull(service, session), before);
  });
});
