/**
 * Listening now (spec #2134): the song that last started on one of an account's phones, kept
 * one per account and served until replaced or cleared. The phone decides when to send
 * a start and what it holds (`@wave/core`'s `listeningStart`); the service checks it with Core's
 * `parseListeningStart`, stamps it with its own clock and serves it as kept. It computes nothing.
 *
 * Only a public profile's start is kept and served: the synced Public profile switch (Core's
 * `PUBLIC_PROFILE_SETTING`) is the account's `preferences` row, off when it holds "off".
 */

import type { Client, InValue } from "./turso.ts";
import { type ListeningStart, PUBLIC_PROFILE_SETTING, writePublicProfile } from "@wave/core";

/** The `preferences` value (JSON-encoded, `tables.ts`) that says the profile is private. */
const PRIVATE = JSON.stringify(writePublicProfile(false));

/** SQL true while the account [account] (a column or `?`) has turned its Public profile off. */
const isPrivate = (account: string): string =>
  `EXISTS (SELECT 1 FROM preferences p
           WHERE p.account_id = ${account} AND p.id = ? AND p.deleted = 0 AND p.value = ?)`;

const PRIVATE_ARGS: readonly InValue[] = [PUBLIC_PROFILE_SETTING, PRIVATE];

/**
 * Keeps [start] as [accountId]'s, started at [at], replacing the one it had; false, keeping
 * nothing, when the account's profile is private. One statement.
 */
export const keepListening = async (
  db: Client,
  accountId: string,
  start: ListeningStart,
  at: number,
): Promise<boolean> => {
  const kept = await db.execute({
    sql: `INSERT INTO listening (account_id, song, started_at)
          SELECT ?, ?, ? WHERE NOT ${isPrivate("?")}
          ON CONFLICT (account_id) DO UPDATE SET
            song = excluded.song, started_at = excluded.started_at`,
    args: [accountId, JSON.stringify(start), at, accountId, ...PRIVATE_ARGS],
  });
  return kept.rowsAffected === 1;
};

/** The statement that deletes [accountId]'s start, if it has one. */
export const removeListening = (accountId: string) => ({
  sql: "DELETE FROM listening WHERE account_id = ?",
  args: [accountId],
});

/**
 * Run before an accepted profile setting in its write transaction. Going private clears
 * the start even if DELETE /orbit never arrives. A legacy private profile might still have
 * a hidden start, so discard that before making it public again.
 */
export const clearPrivateListening = (accountId: string, nextValue: unknown) =>
  nextValue === PRIVATE
    ? removeListening(accountId)
    : {
        sql: `DELETE FROM listening WHERE account_id = ? AND ${isPrivate("?")}`,
        args: [accountId, accountId, ...PRIVATE_ARGS],
      };

/**
 * One row at most per other public account, in account key order. Keep the stored song
 * JSON intact and send the service's clock for the phone to judge whether it is playing.
 */
export const servedListening = async (
  db: Client,
  accountId: string,
  now: number,
): Promise<string> => {
  const result = await db.execute({
    sql: `SELECT l.account_id, l.song, l.started_at FROM listening l
          WHERE l.account_id <> ? AND NOT ${isPrivate("l.account_id")}
          ORDER BY l.account_id`,
    args: [accountId, ...PRIVATE_ARGS],
  });
  const rows = result.rows.map(
    (row) =>
      `{"accountId":${JSON.stringify(String(row.account_id))},"song":${String(row.song)},"startedAt":${Number(row.started_at)}}`,
  );
  return `{"now":${now},"listening":[${rows.join(",")}]}`;
};
