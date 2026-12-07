/** Read-only inventory and compatibility evidence for the policy selected in #1122. */
import type { Client } from "@libsql/client";
import { SYNC_LIMITS } from "./limits.ts";
import { SYNC_TABLES } from "./tables.ts";

export interface PreflightOptions {
  readonly db?: Client;
  readonly environmentAlias: string;
  readonly source: "live" | "fixture";
  readonly sourceRevision?: string;
  readonly now?: () => number;
}

interface Capacity {
  readonly count: number;
  readonly limit: number;
  readonly headroom: number;
}

interface AccountInventory {
  readonly label: string;
  readonly sessions: Capacity;
  readonly retained: Readonly<Record<string, Capacity & { live: number; tombstones: number }>>;
}

interface Inventory {
  readonly accounts: Capacity;
  readonly perAccount: readonly AccountInventory[];
}

interface CompatibilityReport {
  readonly result: "compatible" | "incompatible" | "insufficient-evidence";
  readonly liveEvidencePending: boolean;
  readonly environmentAlias: string;
  readonly source: "live" | "fixture";
  readonly sourceRevision: string | null;
  readonly observedAt: string;
  readonly reasons: readonly string[];
  readonly inventory: Inventory | null;
}

const capacity = (count: number, limit: number): Capacity => ({ count, limit, headroom: limit - count });
const SESSION_IDLE_MS = 90 * 24 * 60 * 60 * 1000;

const readInventory = async (db: Client, at: number): Promise<Inventory> => {
  // Each expression returns counts only. Account identifiers never leave the database.
  const retained = SYNC_TABLES.flatMap((table) => [
    `(SELECT count(*) FROM ${table.sqlName} WHERE account_id = a.id) AS ${table.name}`,
    `(SELECT count(*) FROM ${table.sqlName} WHERE account_id = a.id${table.kind === "plays" ? " AND 0" : " AND deleted = 1"}) AS ${table.name}_deleted`,
  ]);
  const [accounts] = await db.batch([
    {
      sql: `SELECT (SELECT count(*) FROM sessions WHERE account_id = a.id AND last_used_at > ?) AS valid_sessions,
                   ${retained.join(", ")} FROM accounts a ORDER BY a.id`,
      args: [at - SESSION_IDLE_MS],
    },
  ], "read");
  const perAccount = (accounts?.rows ?? []).map((row, index): AccountInventory => ({
    label: `account-${index + 1}`,
    sessions: capacity(Number(row.valid_sessions), 10),
    retained: Object.fromEntries(SYNC_TABLES.map((table) => {
      const count = Number(row[table.name]);
      const tombstones = Number(row[`${table.name}_deleted`]);
      return [table.name, { ...capacity(count, SYNC_LIMITS[table.limit]), live: count - tombstones, tombstones }];
    })),
  }));
  return { accounts: capacity(perAccount.length, 10), perAccount };
};

export const compatibilityPreflight = async (options: PreflightOptions): Promise<CompatibilityReport> => {
  const at = (options.now ?? Date.now)();
  const inventory = options.db === undefined ? null : await readInventory(options.db, at);
  return {
    result: "insufficient-evidence",
    liveEvidencePending: true,
    environmentAlias: options.environmentAlias,
    source: options.source,
    sourceRevision: options.sourceRevision ?? null,
    observedAt: new Date(at).toISOString(),
    reasons: inventory === null ? ["inventory-unavailable"] : ["client-observations-pending"],
    inventory,
  };
};
