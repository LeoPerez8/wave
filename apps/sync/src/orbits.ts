/**
 * Public orbit summaries (spec #1965, "The service stores and serves it"): the summary a phone
 * builds of its account's orbit and taste (`@wave/core`'s `orbitSummary`), kept one per account
 * and handed to the other accounts. The service computes nothing: it checks a summary with
 * Core's `parseOrbitSummary`, keeps it as that gives it back, and serves it as kept.
 */

import { removeListening } from "./listening.ts";
import type { Client } from "./turso.ts";
import { type OrbitSummary, recentWindowStart } from "@wave/core";

/** Keeps [summary] as [accountId]'s, replacing the one it had. */
export const keepOrbit = async (
  db: Client,
  accountId: string,
  summary: OrbitSummary,
  at: number,
): Promise<void> => {
  await db.execute({
    sql: `INSERT INTO public_orbits (account_id, summary, updated_at) VALUES (?, ?, ?)
          ON CONFLICT (account_id) DO UPDATE SET
            summary = excluded.summary, updated_at = excluded.updated_at`,
    args: [accountId, JSON.stringify(summary), at],
  });
};

/**
 * Deletes [accountId]'s summary and its Listening now start (`listening.ts`), if it has them:
 * the profile went private, or the orbit emptied.
 */
export const removeOrbit = async (db: Client, accountId: string): Promise<void> => {
  await db.batch(
    [
      { sql: "DELETE FROM public_orbits WHERE account_id = ?", args: [accountId] },
      removeListening(accountId),
    ],
    "write",
  );
};

/**
 * `GET /v1/orbits`'s body for [accountId] at [now]: every other account's summary put in the
 * last 14 days (Core's `recentWindowStart`) by the service's clock, never the phone's (its `at`),
 * each with the account's id, name and photo as a collaboration's members are listed. An account
 * without a name is left out: nobody could tell it apart. A summary goes out as the JSON it was
 * kept as, so the Worker never parses one.
 */
export const servedOrbits = async (db: Client, accountId: string, now: number): Promise<string> => {
  const result = await db.execute({
    sql: `SELECT o.account_id, o.summary, a.name, a.photo_url
          FROM public_orbits o JOIN accounts a ON a.id = o.account_id
          WHERE o.account_id <> ? AND o.updated_at >= ? AND a.name IS NOT NULL
          ORDER BY o.account_id`,
    args: [accountId, recentWindowStart(now)],
  });
  const orbits = result.rows.map((row) => {
    const who = JSON.stringify({
      accountId: String(row.account_id),
      name: String(row.name),
      photoUrl: typeof row.photo_url === "string" ? row.photo_url : null,
    });
    return `${who.slice(0, -1)},"summary":${String(row.summary)}}`;
  });
  return `{"orbits":[${orbits.join(",")}]}`;
};
