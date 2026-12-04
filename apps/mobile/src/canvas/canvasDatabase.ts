import * as schema from "@wave/client/db/schema";
import { drizzle } from "drizzle-orm/sql-js";
import initSqlJs, { type BindParams } from "sql.js";
import { migrateDatabase, type LibraryDatabase } from "@wave/client";
import type { CanvasParams } from "@wave/core";
import type { ReadConnection } from "@wave/client/db/offThreadReads";
import { mountArtworkCache } from "./artworkCache";

type Opened = {
  readonly row: (sql: string, params?: BindParams) => Record<string, unknown> | undefined;
  readonly exec: (statements: string) => void;
  readonly db: ReturnType<typeof drizzle<typeof schema>>;
  readonly reads?: ReadConnection;
};
let opened: Opened | null = null;

/** Open a local snapshot or a fresh Library; all changes live in this page's memory. */
export const loadCanvasDatabase = async (
  params: Pick<CanvasParams, "db" | "hold">,
): Promise<void> => {
  const SQL = await initSqlJs({ locateFile: () => "/canvas/data/sql-wasm.wasm" });
  let image: Uint8Array | undefined;
  if (params.db === "snapshot") {
    const response = await fetch("/canvas/data/wave.db");
    if (!response.ok)
      throw new Error(`Snapshot HTTP ${response.status}: run canvas:snapshot first`);
    image = new Uint8Array(await response.arrayBuffer());
  }
  const client = new SQL.Database(image);
  const db = drizzle(client, { schema });
  // The fake player reads before the app's service graph migrates the connection.
  migrateDatabase(db as unknown as LibraryDatabase);
  mountArtworkCache((statements) => client.exec(statements));
  const row: Opened["row"] = (sql, params) => {
    const statement = client.prepare(sql, params);
    try {
      return statement.step() ? statement.getAsObject() : undefined;
    } finally {
      statement.free();
    }
  };
  opened = {
    row,
    exec: (statements) => void client.exec(statements),
    db,
    // Keep migrations and writes synchronous; suspend the app's asynchronous read boundary.
    ...(params.hold === "reads" ? { reads: { snapshot: () => new Promise(() => {}) } } : {}),
  };
};

export const canvasDatabase = (): Opened => {
  if (opened === null) throw new Error("Canvas database not loaded");
  return opened;
};
