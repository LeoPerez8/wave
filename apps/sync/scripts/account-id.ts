/**
 * Prints the id of the Wave account whose Google email is the argument, from the sync database
 * at TURSO_DATABASE_URL (with TURSO_AUTH_TOKEN), taken from the shell's environment. It only
 * reads. `scripts/fetch-logs.sh` uses it to find an account's app logs.
 *
 *   node scripts/account-id.ts ana@example.com
 *
 * Exits 1 when no account has that email.
 */

import { createClient } from "@libsql/client";

const email = process.argv[2]?.trim().toLowerCase() ?? "";
if (!email.includes("@")) {
  console.error("Give the account's email.");
  process.exit(64);
}
const url = process.env.TURSO_DATABASE_URL;
if (url === undefined || url === "") {
  console.error("TURSO_DATABASE_URL isn't set.");
  process.exit(64);
}
const authToken = process.env.TURSO_AUTH_TOKEN;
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
