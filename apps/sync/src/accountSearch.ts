/**
 * The invite search (docs/spec.md, Collaborative playlists, Invites): Wave accounts by any part
 * of their Google account name, accents and case aside. It answers the id, the name and the
 * photo, never the email, and never the account searching.
 */

import type { Client } from "@libsql/client";
import { foldAccentsAndCase } from "@wave/core";

/** An account as the search finds it. */
export interface FoundAccount {
  readonly accountId: string;
  readonly name: string;
  readonly photoUrl: string | null;
}

/** The most accounts one search answers. */
export const SEARCH_RESULTS = 10;

/**
 * The accounts other than [accountId] whose name holds [query], by name. A blank query finds no
 * one. The service holds at most `maxAccounts` accounts, so it reads every named one and folds
 * the names here: SQLite can't fold accents.
 */
export const searchAccounts = async (
  db: Client,
  query: string,
  accountId: string,
): Promise<FoundAccount[]> => {
  const wanted = foldAccentsAndCase(query);
  if (wanted === "") return [];
  const result = await db.execute({
    sql: `SELECT id, name, photo_url FROM accounts
          WHERE id <> ? AND name IS NOT NULL AND trim(name) <> ''
          ORDER BY name, id`,
    args: [accountId],
  });
  return result.rows
    .filter((row) => foldAccentsAndCase(String(row.name)).includes(wanted))
    .slice(0, SEARCH_RESULTS)
    .map((row) => ({
      accountId: String(row.id),
      name: String(row.name),
      photoUrl: typeof row.photo_url === "string" ? row.photo_url : null,
    }));
};
