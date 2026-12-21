/** Run only after recording the rollout evidence in #2533. Never called by deploy. */
import { createClient } from "@libsql/client";
import { retireLegacyAccounts } from "../src/migrations.ts";
import { credential } from "./credential.ts";

const [confirmation, expectedHost, ...extra] = process.argv.slice(2);
if (confirmation !== "--confirm-2533" || !expectedHost || extra.length) {
  throw new Error("Read the retirement checklist in README.md before proceeding.");
}
const url = credential("TURSO_DATABASE_URL");
if (!url || new URL(url).hostname !== expectedHost) {
  throw new Error("The selected database does not match the approved host.");
}
const authToken = credential("TURSO_AUTH_TOKEN", "TURSO_DB_TOKEN");
if (!authToken) throw new Error("Missing database token.");
const db = createClient({ url, authToken });
try {
  const applied = await retireLegacyAccounts(db);
  const remaining = await db.execute(
    "SELECT name FROM sqlite_master WHERE name IN ('soulseek_accounts', 'forget_legacy_account')",
  );
  if (remaining.rows.length) throw new Error("Residual objects found. Keep the database isolated.");
  console.log(applied ? "Retirement applied and verified." : "Retirement already verified.");
} finally {
  db.close();
}
