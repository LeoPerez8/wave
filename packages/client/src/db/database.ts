/** Types every query module over the library database shares. */
import type { ExtractTablesWithRelations, SQLWrapper } from "drizzle-orm";
import type {
  BaseSQLiteDatabase,
  SQLiteTransaction,
  SQLiteTransactionConfig,
} from "drizzle-orm/sqlite-core";

import type * as schema from "./schema.ts";

/**
 * What Drizzle's types leave out: a raw `get` with no row answers `null` on the phone. The
 * desktop's driver answers `undefined`, so compare a row with `== null`.
 */
interface RawGet {
  get<T = unknown>(query: SQLWrapper | string): T | null;
  transaction<T>(
    run: (
      tx: RawGet &
        SQLiteTransaction<
          "sync",
          unknown,
          typeof schema,
          ExtractTablesWithRelations<typeof schema>
        >,
    ) => T,
    config?: SQLiteTransactionConfig,
  ): T;
}

/** The library database, on the phone (expo-sqlite), the desktop or in tests (sql.js). */
export type LibraryDatabase = RawGet & BaseSQLiteDatabase<"sync", unknown, typeof schema>;

/** A window of a list: `limit` rows from `offset`. */
export interface RowPage {
  readonly offset: number;
  readonly limit: number;
}
