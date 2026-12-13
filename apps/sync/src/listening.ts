/**
 * Listening now (spec #2134): the song that last started on one of an account's phones, kept
 * one per account and served to the other accounts for an hour. The phone decides when to send
 * a start and what it holds (`@wave/core`'s `listeningStart`); the service checks it with Core's
 * `parseListeningStart`, stamps it with its own clock and serves it as kept. It computes nothing.
 *
 * Only a public profile's start is kept and served: the synced Public profile switch (Core's
 * `PUBLIC_PROFILE_SETTING`) is the account's `preferences` row, off when it holds "off".
 */

import type { Client, InValue } from "./turso.ts";
import {
  type ListeningStart,
  listeningWindowStart,
  PUBLIC_PROFILE_SETTING,
  writePublicProfile,
} from "@wave/core";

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
 * `GET /v1/listening`'s body for [accountId] at [now]: every other public account's start from
 * the last hour (Core's `listeningWindowStart`) by the service's clock, with the account's id,
 * plus [now], which the phone counts the time since a start from. A start goes out as the JSON
 * it was kept as, so the Worker never parses one. One query, on `started_at`'s index.
 */
export const servedListening = async (
  db: Client,
  accountId: string,
  now: number,
): Promise<string> => {
  const result = await db.execute({
    sql: `SELECT l.account_id, l.song, l.started_at FROM listening l
          WHERE l.started_at > ? AND l.account_id <> ? AND NOT ${isPrivate("l.account_id")}
          ORDER BY l.account_id`,
    args: [listeningWindowStart(now), accountId, ...PRIVATE_ARGS],
  });
  const rows = result.rows.map(
    (row) =>
      `{"accountId":${JSON.stringify(String(row.account_id))},"song":${String(row.song)},"startedAt":${Number(row.started_at)}}`,
  );
  return `{"now":${now},"listening":[${rows.join(",")}]}`;
};
