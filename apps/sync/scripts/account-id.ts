/**
 * Prints the id of the Wave account whose Google email is the argument, from the sync database
 * at TURSO_DATABASE_URL (with TURSO_AUTH_TOKEN, a database token). It only reads.
 * `scripts/fetch-logs.sh` uses it to find an account's app logs.
 *
 *   node scripts/account-id.ts ana@example.com
 *
 * Each credential comes from the shell's environment, else from Windows' Credential Manager
 * through the owner's helper (`~/.wave/credential.ps1`, or WAVE_CREDENTIAL_SCRIPT; target
 * `wave-sync/<NAME>`), never from a command line. The stored token is `wave-sync/TURSO_DB_TOKEN`:
 * `wave-sync/TURSO_AUTH_TOKEN` there is the owner's Turso platform token, which the database
 * refuses. Exits 1 when no account has that email.
 */

import { createClient } from "@libsql/client";
import { credential } from "./credential.ts";

const email = process.argv[2]?.trim().toLowerCase() ?? "";
if (!email.includes("@")) {
  console.error("Give the account's email.");
  process.exit(64);
}
const url = credential("TURSO_DATABASE_URL");
if (url === undefined) {
  console.error("Set TURSO_DATABASE_URL (and TURSO_AUTH_TOKEN) to find an account by email.");
  process.exit(64);
}
const authToken = credential("TURSO_AUTH_TOKEN", "TURSO_DB_TOKEN");
const db = createClient({ url, ...(authToken === undefined ? {} : { authToken }) });
try {
  const result = await db.execute({
    sql: "SELECT id FROM accounts WHERE lower(email) = ?",
    args: [email],
  });
  const id = result.rows[0]?.id;
  if (typeof id !== "string") {
    console.error("No Wave account has that email.");
    process.exit(1);
  }
  console.log(id);
} finally {
  db.close();
}
