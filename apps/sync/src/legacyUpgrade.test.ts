import assert from "node:assert/strict";
import { test } from "node:test";
import { migrate, retireLegacyAccounts } from "./migrations.ts";
import { favorite, freshDatabase, harness, pull, push, requestAccountDeletion } from "./testing.ts";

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
  // A deploy migrates before the Worker serves: a pull reads every synced table.
  await migrate(db);
  const before = await pull(service, phone);
  assert.equal(before.favorites.length, 1);
  assert.equal(before.preferences.length, 2);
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

test("ordinary deploys leave the dedicated table until explicit retirement, even on fresh installs", async () => {
  const db = await freshDatabase();
  assert.deepEqual(await migrate(db), []);
  const objects = async () =>
    (
      await db.execute(
        "SELECT name FROM sqlite_master WHERE name IN ('soulseek_accounts','forget_legacy_account')",
      )
    ).rows.length;
  assert.equal(await objects(), 2);
  assert.equal(await retireLegacyAccounts(db), true);
  assert.equal(await objects(), 0);
  assert.equal(await retireLegacyAccounts(db), false);
  assert.deepEqual(await migrate(db), []);
  assert.equal(await objects(), 0);
});

test("retirement rolls back on interruption and preserves accounts, sessions and plays on retry", async () => {
  const db = await legacyDatabase();
  await assert.rejects(retireLegacyAccounts(db), /compatible Worker/);
  await migrate(db);
  const service = await harness({}, db);
  const phone = await service.signIn();
  await push(service, phone, {
    favorites: [favorite("song-1", 1)],
    plays: [
      {
        id: "play-1",
        songId: "song-1",
        startedAt: 1,
        listenedMs: 20_000,
        durationMs: null,
        endReason: "skipped",
        counted: true,
        contextType: null,
        contextId: null,
        source: "auto",
        importedFrom: "blackplayer",
      },
    ],
  });
  const before = await pull(service, phone);
  assert.equal(before.plays.length, 1);
  const snapshot = async () =>
    Promise.all(
      ["accounts", "sessions"].map(
        async (table) => (await db.execute("SELECT * FROM " + table + " ORDER BY rowid")).rows,
      ),
    );
  const identities = await snapshot();
  await db.execute(
    "CREATE TRIGGER interrupt BEFORE INSERT ON migrations BEGIN SELECT RAISE(ABORT,'interrupted'); END",
  );
  await assert.rejects(retireLegacyAccounts(db), /interrupted/);
  assert.equal((await db.execute("SELECT count(*) AS n FROM soulseek_accounts")).rows[0]?.n, 2);
  await db.execute("DROP TRIGGER interrupt");
  assert.equal(await retireLegacyAccounts(db), true);
  assert.deepEqual(await snapshot(), identities);
  assert.deepEqual(await pull(service, phone), before);
  assert.equal((await requestAccountDeletion(service, phone)).status, 204);
  assert.equal((await db.execute("SELECT count(*) AS n FROM accounts")).rows[0]?.n, 1);
});
