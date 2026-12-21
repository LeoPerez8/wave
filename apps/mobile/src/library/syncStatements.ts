import type {
  SQLiteBindParams,
  SQLiteDatabase,
  SQLiteExecuteSyncResult,
  SQLiteRunResult,
  SQLiteStatement,
} from "expo-sqlite";

const LIMIT = 64;

/**
 * The main connection lives as long as the Library does. Drizzle prepares even
 * one-shot queries and never finalizes them. Lease the native statement only
 * while executing, so a Drizzle query kept across evictions can run again.
 */
export const syncStatements = (
  client: SQLiteDatabase,
  /** A statement run for its changes, not its rows (a write): its checkpoint is owed. */
  wrote: () => void = () => {},
): SQLiteDatabase => {
  const idle = new Map<string, SQLiteStatement>();
  // Only idle entries may be evicted. The stack includes transient cursors.
  const active: string[] = [];

  const execute = <T>(
    source: string,
    params: SQLiteBindParams,
    raw: boolean,
    read: (result: SQLiteExecuteSyncResult<unknown>) => T,
  ): T => {
    let statement = idle.get(source);
    if (statement !== undefined) {
      idle.delete(source);
    } else {
      if (idle.size > 0 && idle.size + active.length >= LIMIT) {
        const oldest = idle.keys().next().value!;
        const evicted = idle.get(oldest)!;
        idle.delete(oldest);
        evicted.finalizeSync();
      }
      statement = client.prepareSync(source);
    }
    const transient = active.includes(source) || active.length >= LIMIT;
    active.push(source);
    let value: T;
    try {
      const result = raw
        ? statement.executeForRawResultSync(params)
        : statement.executeSync(params);
      value = read(result);
      result.resetSync();
    } catch (error) {
      try {
        statement.finalizeSync();
      } catch {
        // SQLite can report the failed step again while destroying the statement.
      }
      throw error;
    } finally {
      active.pop();
    }
    if (transient) statement.finalizeSync();
    else idle.set(source, statement);
    return value;
  };

  // ExpoSQLitePreparedQuery consumes exactly one of these paths. In particular
  // run() reads both metadata fields without ever reading rows. Start the lease
  // on consumption so no live cursor escapes to a later Drizzle call.
  const prepareSync = (source: string) => ({
    executeSync(params: SQLiteBindParams) {
      let written: SQLiteRunResult | undefined;
      const run = () => {
        if (written === undefined) {
          written = execute(source, params, false, ({ changes, lastInsertRowId }) => ({
            changes,
            lastInsertRowId,
          }));
          wrote();
        }
        return written;
      };
      return {
        get changes() {
          return run().changes;
        },
        get lastInsertRowId() {
          return run().lastInsertRowId;
        },
        getFirstSync: () => execute(source, params, false, (result) => result.getFirstSync()),
        getAllSync: () => execute(source, params, false, (result) => result.getAllSync()),
      };
    },
    executeForRawResultSync: (params: SQLiteBindParams) => ({
      getAllSync: () => execute(source, params, true, (result) => result.getAllSync()),
    }),
  });
  return Object.create(client, { prepareSync: { value: prepareSync } });
};
