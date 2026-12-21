import { SqliteDriver, DatabaseError, type LibraryDatabase } from "@wave/client";
import {
  READ_CONNECTION_SETTINGS,
  readConnections,
  type ReadConnection,
} from "@wave/client/db/offThreadReads";
import * as schema from "@wave/client/db/schema";
import {
  PASSIVE_CHECKPOINT,
  WRITE_CONNECTION_AUTOCHECKPOINT,
  walCheckpoints,
} from "@wave/client/db/walCheckpoints";
import { drizzle } from "drizzle-orm/expo-sqlite";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import { openDatabaseAsync, openDatabaseSync, type SQLiteDatabase } from "expo-sqlite";
import { syncStatements } from "./syncStatements.ts";

/**
 * The main connection's WAL checkpoints, run on a connection of their own off the JS thread
 * (`walCheckpoints`, #2467); without the asynchronous API, the main connection keeps its own.
 */
const checkpointsFor = (client: SQLiteDatabase): (() => void) => {
  if (typeof openDatabaseAsync !== "function") return () => {};
  let connection: Promise<SQLiteDatabase> | null = null;
  let warned = false;
  const checkpoints = walCheckpoints({
    checkpoint: async () => {
      connection ??= openDatabaseAsync("wave.db", { useNewConnection: true }).catch((cause) => {
        connection = null;
        throw cause;
      });
      await (await connection).execAsync(PASSIVE_CHECKPOINT);
    },
    schedule: (ms, run) => {
      setTimeout(run, ms);
    },
    failed: (cause) => {
      if (warned) return;
      warned = true;
      console.warn("[wave] Couldn't checkpoint the Library off the JS thread", cause);
    },
  });
  client.execSync(`PRAGMA wal_autocheckpoint = ${WRITE_CONNECTION_AUTOCHECKPOINT}`);
  return checkpoints.wrote;
};

/**
 * The phone keeps the same file and connection lifetime as before the package
 * move. Writes stay on that connection, in order on the JS thread; reads go to
 * two more connections to the same file, run through expo-sqlite's
 * asynchronous API (#1348). Each opens on the first read, after the main
 * connection has migrated the file; WAL lets them read while it writes. One
 * more copies the WAL into the file after writes (`checkpointsFor`).
 */
export const sqliteDriverLayer = Layer.effect(
  SqliteDriver,
  Effect.try({
    try: () => {
      const client = openDatabaseSync("wave.db");
      const reads =
        typeof openDatabaseAsync === "function"
          ? readConnections(async () => {
              const reader = await openDatabaseAsync("wave.db", { useNewConnection: true });
              await reader.execAsync(READ_CONNECTION_SETTINGS);
              return reader;
            })
          : undefined;
      return {
        db: drizzle(syncStatements(client, checkpointsFor(client)), { schema }),
        exec: (statements: string) => client.execSync(statements),
        reads,
        ...(reads && typeof requestAnimationFrame === "function"
          ? {
              initializeReleaseAnswers: (db: LibraryDatabase, readConnection: ReadConnection) => {
                requestAnimationFrame(() =>
                  setTimeout(() => {
                    void import("./releaseAnswers.ts")
                      .then(({ initializeReleaseAnswers }) =>
                        initializeReleaseAnswers(db, readConnection),
                      )
                      .catch((cause) =>
                        console.warn("[wave] Couldn't migrate release-date answers", cause),
                      );
                  }, 0),
                );
              },
            }
          : {}),
      };
    },
    catch: (cause) => new DatabaseError({ cause }),
  }),
);
