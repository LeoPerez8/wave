import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";
import { databaseConfig } from "../scripts/credential.ts";
import { freshDatabaseFile, harness, skipDurability } from "./testing.ts";

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), "..", "scripts", "migrate.ts");

test("local migrations never request Turso credentials", () => {
  for (const url of ["file:sync.db", "file:C:/sync.db", "file::memory:", ":memory:"]) {
    const config = databaseConfig(url, () => assert.fail("unexpected credential lookup"));
    assert.deepEqual(config, { url });
  }
});

test("remote migrations request the database token", () => {
  const url = "libsql://example.invalid";
  const config = databaseConfig(url, (name, target) => {
    assert.equal(name, "TURSO_AUTH_TOKEN");
    assert.equal(target, "TURSO_DB_TOKEN");
    return "fixture";
  });
  assert.deepEqual(config, { url, authToken: "fixture" });
});

/** A database file holding [accounts] accounts, made by signing in. */
const databaseWith = async (accounts: number): Promise<string> => {
  const url = await freshDatabaseFile();
  const db = createClient({ url });
  await skipDurability(db);
  const service = await harness({ limits: { maxAccounts: 100, maxNewAccountsPerDay: 100 } }, db);
  for (let n = 1; n <= accounts; n++) {
    const response = await service.request("POST", "/v1/session", {
      json: {
        idToken: await service.google.idToken({ sub: `sub-${n}`, email: `p${n}@example.com` }),
      },
    });
    assert.equal(response.status, 200);
  }
  db.close();
  return url;
};

/** An empty database file's URL, deleted when the test file ends. */
const emptyDatabase = (): string => {
  const dir = mkdtempSync(join(tmpdir(), "wave-sync-rollout-"));
  after(() => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Windows can hold the file a moment after closing; it's a temp dir.
    }
  });
  return `file:${join(dir, "sync.db").replaceAll("\\", "/")}`;
};

/** The migrations [url]'s database has run. */
const migrationsRun = async (url: string): Promise<string[]> => {
  const db = createClient({ url });
  try {
    const result = await db.execute("SELECT id FROM migrations ORDER BY id");
    return result.rows.map((row) => String(row.id));
  } finally {
    db.close();
  }
};

/**
 * Runs the deploy's migration step against [url], as `pnpm run deploy` does before `wrangler deploy`.
 * Asynchronous, so the tests below can run theirs at once.
 */
const runDeployMigration = (
  url: string,
): Promise<{ status: number | null; stdout: string; stderr: string }> => {
  const { TURSO_AUTH_TOKEN: _, ...env } = process.env;
  const child = spawn(process.execPath, [SCRIPT], {
    env: { ...env, TURSO_DATABASE_URL: url },
    windowsHide: true,
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => (stdout += chunk));
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
  return new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
};

// Each test spawns the script, which takes seconds to start; they share nothing, so they run at once.
describe("the deploy's account-capacity stop", { concurrency: true }, () => {
  test("lets the deploy go on with ten accounts", async () => {
    const run = await runDeployMigration(await databaseWith(10));
    assert.equal(run.status, 0, run.stderr);
  });

  test("stops the deploy when more accounts exist than the service admits, removing none", async () => {
    const url = await databaseWith(11);
    const run = await runDeployMigration(url);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /11 accounts/);
    assert.match(run.stderr, /maxAccounts is 10/);
    const db = createClient({ url });
    try {
      const held = await db.execute("SELECT count(*) AS n FROM accounts");
      assert.equal(Number(held.rows[0]?.n), 11);
    } finally {
      db.close();
    }
  });

  test("a stopped deploy leaves the schema as it was: no pending migration runs", async () => {
    const url = await freshDatabaseFile({ until: "0012_upstream_usage" });
    const db = createClient({ url });
    try {
      for (let n = 1; n <= 11; n++) {
        await db.execute({
          sql: "INSERT INTO accounts (id, google_sub, email, created_at) VALUES (?, ?, ?, ?)",
          args: [`account-${n}`, `sub-${n}`, `p${n}@example.com`, n],
        });
      }
    } finally {
      db.close();
    }
    const before = await migrationsRun(url);

    const run = await runDeployMigration(url);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /11 accounts/);
    assert.deepEqual(await migrationsRun(url), before);
    assert.ok(!before.includes("0013_usage_warnings"));
  });

  test("a database with no tables yet gets every migration", async () => {
    const url = emptyDatabase();
    const run = await runDeployMigration(url);
    assert.equal(run.status, 0, run.stderr);
    assert.ok((await migrationsRun(url)).includes("0013_usage_warnings"));
  });
});
