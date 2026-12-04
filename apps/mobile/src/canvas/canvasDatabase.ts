import * as schema from "@wave/client/db/schema";
import { drizzle } from "drizzle-orm/sql-js";
import initSqlJs, { type BindParams } from "sql.js";
import { mountArtworkCache } from "./artworkCache";

type Opened = {
  readonly row: (sql: string, params?: BindParams) => Record<string, unknown> | undefined;
  readonly exec: (statements: string) => void;
  readonly db: ReturnType<typeof drizzle<typeof schema>>;
};
let opened: Opened | null = null;

/** Open only the local snapshot; all changes live in this page's memory. */
export const loadCanvasDatabase = async (): Promise<void> => {
  const SQL = await initSqlJs({ locateFile: () => "/canvas/data/sql-wasm.wasm" });
  const response = await fetch("/canvas/data/wave.db");
  if (!response.ok) throw new Error(`Snapshot HTTP ${response.status}: run canvas:snapshot first`);
  const client = new SQL.Database(new Uint8Array(await response.arrayBuffer()));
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
    db: drizzle(client, { schema }),
  };
};

export const canvasDatabase = (): Opened => {
  if (opened === null) throw new Error("Canvas database not loaded");
  return opened;
};
