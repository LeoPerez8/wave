import assert from "node:assert/strict";
import { test } from "node:test";
import { migrate } from "./migrations.ts";
import { favorite, freshDatabase, harness, pull, push } from "./testing.ts";

test("legacy credential requests can fail twice without losing sessions or sync history", async (t) => {
  const destinations: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: RequestInfo | URL) => {
    destinations.push(new URL(input instanceof Request ? input.url : String(input)).origin);
    throw new Error("unexpected external request");
  });
  const db = await legacyDatabase();
  const service = await harness({ googleDesktopClientId: "desktop-oauth-test-audience" }, db);
  const phone = await service.signIn();
  const changes = {
    favorites: [favorite("song-1", 1)],
    preferences: ["settings.bestQuality", "glass"].map((id) => ({
      id,
      changedAt: 1,
      phoneId: "phone-a",
      deleted: false,
      value: "on",
    })),
  };
  await push(service, phone, changes);
  const before = await pull(service, phone);
  assert.equal(before.favorites.length, 1);
  assert.equal(before.preferences.length, 2);
  await migrate(db);
  assert.deepEqual(await migrate(db), []);
  const desktop = await service.signIn({ aud: "desktop-oauth-test-audience" });
  for (const session of [phone, desktop]) {
    for (let retry = 0; retry < 2; retry++) {
      for (const method of ["GET", "PUT"]) {
        const response = await service.request(method, "/v1/soulseek", {
          session,
          ...(method === "PUT" ? { json: { username: "dummy", password: "fixture" } } : {}),
        });
        assert.equal(response.status, 404);
        assert.deepEqual(await response.json(), { error: "not_found" });
      }
      await push(service, session, changes);
      assert.deepEqual((await pull(service, session)).favorites, before.favorites);
      assert.deepEqual((await pull(service, session)).preferences, before.preferences);
      assert.deepEqual((await pull(service, session, before.cursor)).favorites, []);
    }
  }
  assert.equal((await service.request("DELETE", "/v1/session", { session: phone })).status, 204);
  assert.equal((await service.request("GET", "/v1/soulseek", { session: phone })).status, 404);
  assert.equal((await service.request("GET", "/v1/pull", { session: phone })).status, 401);
  assert.deepEqual((await pull(service, desktop)).favorites, before.favorites);
  assert.deepEqual(destinations, []);
});

/** Frozen at v1.97.1-ti. Synthetic sealed values for legacy-1 and legacy-2, using 32 bytes of 1 and 2 respectively. */
async function legacyDatabase() {
  const db = await freshDatabase({ until: "0028_listening" });
  for (const [index, ciphertext] of [
    "at9p31q08Fv991pg2XbYgv60/7U34H6puvLX3iuUEYF4wso=",
    "5nPo6Cs+agIzCRbL0QE9zM7d+mdNswNpKFS6NFoilXFEk6A=",
  ].entries()) {
    const version = index + 1;
    const id = "legacy-" + version;
    await db.execute({
      sql: "INSERT INTO accounts(id,google_sub,email,created_at) VALUES(?,?,?,1)",
      args: [id, "google-sub-" + version, version === 1 ? "ana@example.com" : "bo@example.com"],
    });
    await db.execute({
      sql: "INSERT INTO soulseek_accounts(account_id,username,password,changed_at,key_version) VALUES(?,?,?,1,?)",
      args: [id, "dummy-" + version, ciphertext, version],
    });
  }
  return db;
}
