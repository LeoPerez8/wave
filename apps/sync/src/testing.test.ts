import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { migrate } from "./migrations.ts";
import { freshDatabase, harness } from "./testing.ts";

const migrationIds = async (db: Awaited<ReturnType<typeof freshDatabase>>): Promise<string[]> =>
  (await db.execute("SELECT id FROM migrations ORDER BY id")).rows.map((row) => String(row.id));

describe("the route tests' setup", () => {
  test("a fresh database has every migration run", async () => {
    const db = await freshDatabase();
    assert.deepEqual(await migrate(db), []);
  });

  test("a database stopped at a migration has run nothing after it, and migrates on", async () => {
    const db = await freshDatabase({ until: "0009_dismissed_suggestions" });
    assert.equal((await migrationIds(db)).at(-1), "0009_dismissed_suggestions");
    const later = await freshDatabase({ until: "0016_account_name" });
    assert.equal((await migrationIds(later)).at(-1), "0016_account_name");
    const again = await freshDatabase({ until: "0009_dismissed_suggestions" });
    assert.equal((await migrationIds(again)).at(-1), "0009_dismissed_suggestions");
    assert.ok((await migrate(db)).length > 0);
  });

  test("no database sees another's rows", async () => {
    const first = await freshDatabase();
    const second = await freshDatabase();
    await first.execute(
      "INSERT INTO accounts (id, google_sub, email, name, created_at) VALUES ('a', 's', 'e', NULL, 1)",
    );
    const count = async (db: typeof first) =>
      Number((await db.execute("SELECT count(*) AS n FROM accounts")).rows[0]?.n);
    assert.equal(await count(first), 1);
    assert.equal(await count(second), 0);
  });

  test("harnesses share Google's key unless one asks for its own", async () => {
    const shared = await harness();
    const alsoShared = await harness();
    const own = await harness({ ownGoogleKeys: true });
    const token = await shared.google.idToken();
    const signIn = (service: typeof shared) =>
      service.request("POST", "/v1/session", { json: { idToken: token } });
    assert.equal((await signIn(alsoShared)).status, 200);
    assert.equal((await signIn(own)).status, 401);
  });
});
